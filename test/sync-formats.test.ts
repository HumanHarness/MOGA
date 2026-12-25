// Copies of one project in two formats (docs/decisions/sync.md#formats): one opens a 2.0 project, which converts it,
// while others still edit the old files. Whatever order they reach the room in, every edit is in the project at the end
// and every copy has the room's files. SCHEDULE_SEED=7 replays one random run,
// SCHEDULE_SEEDS=200 SCHEDULE_STEPS=60 explores more.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { FORMAT } from '../core/format-version.ts';
import { formatFile, isBytes, same, type Change, type Files, type FromRoom, type ToRoom } from '../core/sync-patch.ts';
import { isTree, printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { applyFor } from '../hub/room-apply.ts';
import { UPGRADE } from '../ops/sync-kinds.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { file, member, memoryMedia, type Member } from './collaboration-member.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, settle, ticking, virtualClock } from './live-room.ts';

virtualClock();

// what a conversion does to a group: `card` becomes a file its composition places, `pair` a layer beside the rest, and
// `solo` leaves its one shape in its place; and to a text without a width: `label` says it stands by its middle
const film = `export default (
  <Composition id="main" width={320} height={180} fps={30} duration={4}>
    <Group id="card" x={40} opacity={0.5}>
      <Text id="label" text={"Hi\\nthere"} align="right" size={20} color="#ffffff" />
      <Rect id="plate" start={1} w={(t) => size("label").w + 9} h={20} fill="#111111" />
    </Group>
    <Group id="pair" opacity={0.5}>
      <Rect id="one" w={10} h={10} fill="#222222" />
      <Rect id="two" w={20} h={10} fill="#333333" />
    </Group>
    <Group id="solo" y={9} opacity={0.2}>
      <Rect id="alone" w={20} h={10} fill="#444444" />
    </Group>
    <Rect id="bare" w={20} h={10} fill="#555555" />
  </Composition>
);
`;
const shapes = ['label', 'plate', 'one', 'two', 'alone', 'bare'];
type Room = ReturnType<typeof memoryRoom>;

/** The film's project as an earlier MOGA wrote it in this format. */
function projectIn(format: string): Files {
  const { files } = upgrade([{ path: file, tree: parseTsx(film) }], '2.0', [], format);
  return { 'moga.json': { name: 'Test', format, lang: 'zh' }, ...Object.fromEntries(files.map((f) => [f.path, printTree(f.tree)])) };
}
const EARLIER = ['2.0', '3.0'];

/** Where an element is in a project's files: its file, its path of ids there, and what it says. */
function find(files: Files, id: string): { file: string; at: string; el: TsxEl } | undefined {
  for (const f of Object.keys(files).filter((f) => f.startsWith('compositions/') && f.endsWith('.tsx'))) {
    const tree = files[f] as TsxTree;
    const walk = (els: TsxEl[], ids: string[]): { file: string; at: string; el: TsxEl } | undefined => {
      for (const el of els) {
        const here = [...ids, el.id];
        if (el.id === id) return { file: f, at: here.join('/'), el };
        const in_ = walk(el.children, here);
        if (in_) return in_;
      }
      return undefined;
    };
    const hit = walk(tree.root[0]?.children ?? [], []);
    if (hit) return hit;
  }
  return undefined;
}
const onDisk = (m: Member): Files => {
  const out: Files = { 'moga.json': JSON.parse(fs.readFileSync(path.join(m.dir, 'moga.json'), 'utf8')) };
  for (const f of fs.readdirSync(path.join(m.dir, 'compositions'), { recursive: true }) as string[])
    if (f.endsWith('.tsx')) out[`compositions/${f}`] = parseTsx(fs.readFileSync(path.join(m.dir, 'compositions', f), 'utf8'));
  return out;
};
/** An edit of the element where it is now on this copy: another copy's change can move or remove it while the edit waits
 * for the lock, and the person then finds it where it went. */
async function at(m: Member, id: string, go: (there: { file: string; at: string }) => Promise<unknown>): Promise<boolean> {
  for (;;) {
    const files = onDisk(m);
    const there = find(files, id);
    if (!there) return false;
    try {
      await go(there);
      return true;
    } catch (e) {
      if (same(onDisk(m), files)) throw e;
    }
  }
}
const fill = (m: Member, id: string, value: string | number, attr = 'fill') =>
  at(m, id, (there) => run(m, 'set_tsx_attr', { path: there.file, element: there.at, attr, value: written(value) }));
const written = (v: string | number) => (typeof v === 'number' ? `{${v}}` : JSON.stringify(v));
/** An operation of a copy's, which waits for the project's lock while its sync writes. */
const run = (m: Member, op: string, args?: Record<string, unknown>) => ticking(m.run(op, args) as Promise<unknown>);
const remove = (m: Member, id: string) =>
  at(m, id, ({ file, at: element }) =>
    /^pair\/./.test(element) && /<Layer id="pair"/.test(fs.readFileSync(path.join(m.dir, file), 'utf8'))
      ? run(m, 'write_tsx_nodes', { path: file, layer: 'pair', edit: { edit: 'delete', nodes: [id] } })
      : run(m, 'edit_tsx', { path: file, edit: { edit: 'delete', elements: [element] } }),
  );
const convert = (m: Member) => run(m, 'convert_project');

async function open(t: TestContext, names: string[], files: Files = projectIn('2.0')) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const members = [member(t, room, names[0]!, files)];
  await settle();
  for (const n of names.slice(1)) members.push(member(t, room, n));
  await settle();
  return { room, members };
}

/** Every copy has the room's files, in today's format, each element once and nothing else beside them. */
async function agreed(room: Room, members: Member[], say = '') {
  for (const m of members) m.hold(false);
  await settle();
  await settle();
  const want = Object.keys(room.saved.files).filter((f) => !isBytes(room.saved.files[f]));
  for (const m of members) {
    assert.equal(m.sync.state, 'live', say);
    for (const f of want)
      assert.equal(fs.readFileSync(path.join(m.dir, f), 'utf8'), formatFile(f, room.saved.files[f]), `${m.name} has the room's ${f}; ${say}`);
    assert.deepEqual(
      Object.keys(onDisk(m)).filter((f) => !want.includes(f)),
      [],
      `${m.name} has no file the room has not; ${say}`,
    );
  }
  const drawn: string[] = [];
  for (const f of want.filter((f) => isTree(room.saved.files[f]))) {
    const walk = (el: TsxEl) => {
      if (shapes.includes(el.id)) drawn.push(el.id);
      assert.ok(!/^(draw|out)-\d/.test(el.id), `a conversion went in twice: ${el.id}; ${say}`);
      el.children.forEach(walk);
    };
    (room.saved.files[f] as TsxTree).root.forEach(walk);
  }
  assert.deepEqual([...new Set(drawn)].sort(), drawn.sort(), `each element once; ${say}`);
  // the text without a width says where it stands exactly when the project says the format that asks for it
  if (attr(room, 'label', 'align')) assert.equal(attr(room, 'label', 'anchorX'), format(room) === FORMAT ? '"50%"' : undefined, say);
}
const attr = (room: Room, id: string, name = 'fill') => find(room.saved.files, id)?.el.attrs[name];
const format = (room: Room) => (room.saved.files['moga.json'] as { format?: string }).format;

test('two copies that both convert one project end with one conversion', async (t) => {
  for (const from of EARLIER) {
    const { room, members } = await open(t, ['A', 'B'], projectIn(from));
    for (const m of members) m.hold(true);
    for (const m of members) await convert(m);
    await agreed(room, members, from);
    assert.equal(format(room), FORMAT);
  }
});

test('the domains one copy found in the pages stay in the project when others bring edits made in the old format', async (t) => {
  const files = projectIn('4.0');
  files[file] = (files[file] as string).replace('</Composition>', '<Html id="page" src="pages/one.html" w={9} h={9} /></Composition>');
  files['pages/one.html'] = '<img src="https://cdn.example.com/a.png">';
  for (const first of [0, 1]) {
    // a copy takes pages only when it can take pictures and fonts too
    const room = memoryRoom('owner', undefined, 'org_team');
    const media = memoryMedia();
    const members = [member(t, room, 'A', structuredClone(files), { media })];
    await settle();
    members.push(member(t, room, 'B', false, { media }));
    await settle();
    const [a, b] = [members[first]!, members[1 - first]!];
    a.hold(true);
    b.hold(true);
    await convert(a);
    await fill(b, 'bare', '#abcdef');
    a.hold(false);
    await agreed(room, members, `${first}`);
    assert.equal(attr(room, 'bare'), '"#abcdef"');
    assert.deepEqual((room.saved.files['moga.json'] as { pageDomains?: string[] }).pageDomains, ['cdn.example.com']);
  }
});

test('an alignment set in the format before stands by the middle, and one set in today’s by the edge, whoever comes first', async (t) => {
  for (const first of ['old', 'new'] as const) {
    const { room, members } = await open(t, ['A', 'B'], projectIn('3.0'));
    const [a, b] = members as [Member, Member];
    (first === 'old' ? b : a).hold(true);
    await fill(a, 'label', 'left', 'align');
    await settle();
    await convert(b);
    // written by today's rules: a text of its own, at its left edge
    await run(b, 'edit_tsx', {
      path: file,
      edit: { edit: 'add', parent: 'main', element: { tag: 'Text', id: 'edge', attrs: { text: '"Edge"', align: '"left"' } } },
    });
    await settle();
    await agreed(room, members, first);
    assert.deepEqual([attr(room, 'label', 'align'), attr(room, 'label', 'anchorX')], ['"left"', '"50%"'], first);
    assert.deepEqual([attr(room, 'edge', 'align'), attr(room, 'edge', 'anchorX')], ['"left"', undefined], first);
  }
});

for (const id of ['plate', 'two', 'alone', 'bare'] as const) {
  test(`an edit of ${id} made in the old format goes with it, whoever comes first`, async (t) => {
    for (const first of ['edit', 'conversion'] as const) {
      const { room, members } = await open(t, ['A', 'B']);
      const [a, b] = members as [Member, Member];
      const last = first === 'edit' ? b : a;
      last.hold(true);
      await fill(a, id, '#aa0000');
      await settle();
      // a second edit waits behind the one on its way
      await fill(a, 'label', '#aa0001', 'color');
      await convert(b);
      await settle();
      await agreed(room, members, first);
      assert.equal(format(room), FORMAT);
      assert.equal(attr(room, id), '"#aa0000"', first);
      assert.equal(attr(room, 'label', 'color'), '"#aa0001"', first);
      assert.deepEqual(
        members.map((m) => m.sync.status().dropped),
        [undefined, undefined],
      );
    }
  });
}

test('keyframes and a removal made in the old format go with their elements', async (t) => {
  for (const held of [0, 1]) {
    const { room, members } = await open(t, ['A', 'B']);
    const [a, b] = members as [Member, Member];
    members[held]!.hold(true);
    await run(a, 'set_tsx_attr', { path: file, element: 'card/plate', attr: 'x', value: '{keys(f(0), 0, f(30), 90)}' });
    await remove(a, 'two');
    await convert(b);
    await agreed(room, members);
    assert.match(attr(room, 'plate', 'x') ?? '', /keys\(f\(0\), 0, f\(30\), 90\)/);
    assert.equal(find(room.saved.files, 'two'), undefined);
  }
});

test('an edit made after one copy converted stays when another brings its own conversion', async (t) => {
  const { room, members } = await open(t, ['A', 'B']);
  const [a, b] = members as [Member, Member];
  a.hold(true);
  await fill(a, 'plate', '#aa0000');
  await convert(a);
  await convert(b);
  await settle();
  await fill(b, 'label', '#0000bb', 'color');
  await agreed(room, members);
  assert.equal(attr(room, 'plate'), '"#aa0000"');
  assert.equal(attr(room, 'label', 'color'), '"#0000bb"');
});

test('a copy started again after the project was converted brings the edits it made in the old format', async (t) => {
  const { room, members } = await open(t, ['A', 'B']);
  const [a, b] = members as [Member, Member];
  a.hold(true);
  await fill(a, 'plate', '#aa0000');
  await settle();
  await convert(b);
  await settle();
  a.restart();
  await agreed(room, members);
  assert.equal(attr(room, 'plate'), '"#aa0000"');
});

test('a version restored from before the conversion comes back in the format of the synced project', async (t) => {
  const { room, members } = await open(t, ['A', 'B']);
  const [a, b] = members as [Member, Member];
  await convert(a);
  await settle();
  await fill(b, 'plate', '#0000bb');
  await settle();
  const commits = (await run(a, 'history')) as { id: string; op: string }[];
  await run(a, 'restore', { commit: commits.find((c) => c.op === 'convert_project')!.id, before: true });
  // in that format as it is written (ops/history-restore.ts), so nothing older is ever on the way
  assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir, 'moga.json'), 'utf8')).format, FORMAT);
  await agreed(room, members);
  assert.equal(format(room), FORMAT);
  assert.equal(attr(room, 'plate'), '"#111111"');
});

test('a file that does not parse while the project is converted keeps what is typed in it', async (t) => {
  const { room, members } = await open(t, ['A', 'B']);
  const [a, b] = members as [Member, Member];
  const at = path.join(a.dir, file);
  const typed = fs.readFileSync(at, 'utf8').replace('#555555', '#aa0000').replace('#111111', '#aa0001');
  fs.writeFileSync(at, typed + '<');
  a.sync.noteWrite(at);
  await settle();
  await convert(b);
  await settle();
  assert.equal(fs.readFileSync(at, 'utf8'), typed + '<', 'the person is still typing');
  fs.writeFileSync(at, typed);
  a.sync.noteWrite(at);
  await agreed(room, members);
  assert.equal(attr(room, 'bare'), '"#aa0000"', 'what is still in the file landed');
  // the plate is in a file of its own now: said, and what was typed is kept
  const s = a.sync.status();
  assert.ok((s.dropped ?? 0) > 0);
  assert.ok(s.aside!.some((x) => fs.readFileSync(path.join(a.dir, x.dir, file), 'utf8').includes('#aa0001')));
});

test('an edit of a project still in JSON is kept and said when another copy converted it', async (t) => {
  const json = 'compositions/old.json';
  const old = (text: string) => ({
    version: 2,
    meta: { title: 'Old', width: 320, height: 180, fps: 30, duration: 4, theme: 'light', background: 'transparent' },
    elements: [{ id: 'title', type: 'text', start: 0, duration: 3, props: { text } }],
  });
  for (const held of [0, 1]) {
    const { room, members } = await open(t, ['A', 'B'], { 'moga.json': { name: 'Old' }, [json]: old('before') });
    const [a, b] = members as [Member, Member];
    members[held]!.hold(true);
    fs.writeFileSync(path.join(b.dir, json), JSON.stringify(old('edited'), null, 2) + '\n');
    b.sync.noteWrite(path.join(b.dir, json));
    await settle();
    await convert(a);
    await agreed(room, members);
    // converted from what the other copy had: the edit is not in it, and is there to put back
    const s = b.sync.status();
    const aside = (s.aside ?? []).map((x) => fs.readFileSync(path.join(b.dir, x.dir, json), 'utf8'));
    assert.ok(s.kept?.some((k) => k.file === json) || aside.some((text) => text.includes('edited')), JSON.stringify(s));
  }
});

// MOGA 0.3 and the first 1.0 builds say no format. The Hub is deployed before they are updated.
const who = { id: 'owner', admin: false };
const says = { projectFiles: true, projectSources: true };
const change = (seq: number, changes: Change[], more = {}): ToRoom => ({ t: 'change', ...says, seq, changes, ...more });
const answer = async (room: Room, copy: string, m: ToRoom) => (await room.core.receive(copy, who, m)).map((o) => o.msg)[0] as FromRoom;
const name = (value: string): Change[] => [{ file: 'moga.json', path: ['name'], value }];

test('a copy that says no format syncs until the project is in a newer one, then is told to update', async () => {
  for (const config of [{ name: 'Old' }, { name: 'Old', format: '2.0' }]) {
    const room = memoryRoom();
    assert.equal((await answer(room, 'old', { t: 'hello', ...says })).t, 'state');
    assert.equal((await answer(room, 'old', change(1, [{ file: 'moga.json', path: [], value: config }]))).t, 'applied');
    assert.equal((await answer(room, 'old', change(2, name('Older')))).t, 'applied');
    assert.equal((await answer(room, 'old', { t: 'resync', ...says })).t, 'state');
    const now = { format: config.format ?? '1.0', rev: 2 };
    const raise: Change[] = [{ file: 'moga.json', path: ['format'], value: FORMAT }];
    assert.equal((await answer(room, 'new', change(1, raise, { reads: FORMAT, made: now }))).t, 'applied');
    for (const m of [{ t: 'hello', ...says }, { t: 'resync', ...says }, change(3, name('Lost'))] as ToRoom[])
      assert.deepEqual(await answer(room, 'old', m), UPGRADE);
    assert.equal(room.saved.rev, 3);
  }
});

test('the room takes a change only in its format, and a conversion only of its newest revision', async () => {
  const room = memoryRoom();
  await answer(room, 'a', { t: 'hello', ...says, reads: FORMAT });
  const made = (format: string, rev: number) => ({ reads: FORMAT, made: { format, rev } });
  await answer(room, 'a', change(1, [{ file: 'moga.json', path: [], value: { name: 'Film', format: '2.0' } }], made('1.0', 0)));
  await answer(room, 'a', change(2, name('Two'), made('2.0', 1)));
  const raise: Change[] = [{ file: 'moga.json', path: ['format'], value: FORMAT }];
  const refused = async (m: ToRoom) => {
    const r = await answer(room, 'a', m);
    assert.ok(r.t === 'state' && r.refused, JSON.stringify(r));
  };
  await refused(change(3, raise, made('2.0', 1)));
  assert.equal((await answer(room, 'a', change(4, raise, made('2.0', 2)))).t, 'applied');
  await refused(change(5, name('Late'), made('2.0', 2)));
  await refused(change(6, [{ file: 'moga.json', path: ['format'], value: '2.0' }], made(FORMAT, 3)));
  assert.equal((await answer(room, 'a', change(7, name('Older revision, same format'), made(FORMAT, 1)))).t, 'applied');
  const { said } = await applyFor(room.core, { who, changes: name('Remote'), made: { format: '2.0', rev: 2 } });
  assert.ok('error' in said, 'an agent on the Hub is told to run it again');
});

const steps = Number(process.env.SCHEDULE_STEPS ?? 25);
schedules(
  'edits, removals, conversions, lost answers and restarts of three copies',
  async (seed, random, t) => {
    const pick = <T>(xs: T[]) => xs[Math.floor(random() * xs.length)]!;
    const { room, members } = await open(t, ['A', 'B', 'C'], projectIn(pick(EARLIER)));
    // each copy sets an attribute of its own, so what each element says at the end is its copy's last word
    const own = { A: 'fill', B: 'stroke', C: 'radius' } as Record<string, string>;
    const said = new Map<string, string>();
    const gone = new Set<string>();
    const trace: string[] = [];
    for (let n = 0; n < steps; n++) {
      const m = pick(members);
      const roll = random();
      if (roll < 0.45) {
        const id = pick(shapes.slice(1));
        const value = m.name === 'C' ? n + 1 : `#${(0x100000 + seed * 1000 + n).toString(16).slice(-6)}`;
        if (await fill(m, id, value, own[m.name])) said.set(`${id} ${own[m.name]}`, written(value));
        trace.push(`${m.name} ${id} ${value}`);
      } else if (roll < 0.52) {
        const id = pick(shapes);
        // one that has a size read by another stays
        if (id === 'label' || !(await remove(m, id))) continue;
        gone.add(id);
        trace.push(`${m.name} removes ${id}`);
      } else if (roll < 0.62) {
        await convert(m);
        trace.push(`${m.name} converts`);
      } else if (roll < 0.72) {
        m.hold(true);
        trace.push(`hold ${m.name}`);
      } else if (roll < 0.8) {
        (random() < 0.5 ? m.up : m.down).shift()?.();
        trace.push(`one of ${m.name}`);
      } else if (roll < 0.86) {
        m.hold(false);
        trace.push(`release ${m.name}`);
      } else if (roll < 0.9) {
        m.restart();
        trace.push(`restart ${m.name}`);
      } else {
        await settle();
        trace.push('settle');
      }
    }
    const say = `seed ${seed}: ${trace.join('; ')}`;
    await agreed(room, members, say);
    for (const [k, v] of said) {
      const [id, a] = k.split(' ') as [string, string];
      if (gone.has(id)) continue;
      assert.equal(attr(room, id, a), v, `${k}; ${say}`);
    }
    for (const id of shapes) if (!gone.has(id)) assert.ok(find(room.saved.files, id), `${id} is still there; ${say}`);
  },
  4,
);
