// Issue #2045: whose writes on the home are a chat ask's run while it runs there (ops/live-fence.ts theirEdits,
// personsEdits; sync.md#chats): the person's own edits, another conversation's, a turn of the person's in the ask's
// chat, and a file both the run and the person changed, when the run's lease is lost; and whose turn the ask's tool
// gate belongs to. The devices are test/live-ask-devices.ts.
//
//   node --import ./test/home.ts --test --test-concurrency=1 test/live-agent-attribution.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { schedules } from './collaboration-seeds.ts';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import { memoryRoom, project, tick } from './live-room.ts';
import { gate, homeDevice, mac, runs, sender, until, waits } from './live-ask-devices.ts';

// The person goes on editing on the home while another device's ask runs there: their edits are theirs, never the
// run's, whatever becomes of the run.
test("the person edits on the home while a remote ask runs; the asker cancels: their edits sync and stay, and are not the ask's", async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took', 'executed']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskh', mac, { text: 'make a title' });
  await until(() => home.ran('caskh') === 1, 'took');
  home.go();
  await until(() => runs(room, 'caskh') === 1, "the run's tool landed under the lease");
  const intro = { title: 'intro' };
  home.edit('compositions/intro.json', intro);
  await until(() => room.saved.files['compositions/intro.json'] !== undefined, 'the edit reached the room');
  const introRev = room.applied.find((a) => a.changes.some((c) => c.file === 'compositions/intro.json'))!.rev;
  // the asker cancels while the turn still runs: the run has lost its lease
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => !waits(room, ask.id), 'cancelled');
  for (let i = 0; i < 10; i++) await tick();
  const outro = { title: 'outro' };
  home.edit('compositions/outro.json', outro);
  await until(() => room.saved.files['compositions/outro.json'] !== undefined, "the person's edit syncs while the cancelled run is still going");
  home.go();
  await until(() => {
    const chat = room.saved.files['chats/caskh.json'] as { messages: { code?: string }[] } | undefined;
    return !!chat?.messages.some((m) => m.code === 'ask/cancelled');
  }, 'the run is fenced');
  for (let i = 0; i < 10; i++) await tick();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, 'compositions/intro.json'), 'utf8')), intro, 'not reverted on the home');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, 'compositions/outro.json'), 'utf8')), outro, 'not reverted on the home');
  assert.ok(!fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', 'intro.json')));
  assert.ok(!fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', 'outro.json')));
  const note = (room.saved.files['chats/caskh.json'] as { messages: { code?: string; commits?: { rev: number }[] }[] }).messages.find(
    (m) => m.code === 'ask/cancelled',
  )!;
  assert.ok(note.commits?.length, 'the run landed something under its lease');
  assert.ok(!note.commits.some((c) => c.rev === introRev), `the ask's changes leave out the person's edit (rev ${introRev})`);
});

// Another conversation on the home (the person's own Claude Code chat, writing with its own file tools: no MOGA
// operation) and a later turn of the person's in the ask's own chat are the person's, not the run's: when the asker is
// removed, their writes sync, are not counted as the ask's, and are not reverted.
for (const who of ['another conversation', "the person's own turn in the ask's chat"] as const)
  test(`${who} writes on the home while a remote ask runs; the asker is removed: those writes sync and stay`, async (t) => {
    const org = 'org_agent';
    const room = memoryRoom('u1', undefined, org);
    const home = homeDevice(t, room, ['took', 'executed'], 'person:owner').start();
    await until(() => home.state === 'live', 'home joins');
    const other = sender(t, room, 'person:other', { 'moga.json': { name: 'asks' } }, { id: 'other', name: 'Other' });
    await until(() => other.state === 'live', 'member joins');
    const ask = other.ask('caskx', mac, { text: 'make a title' });
    await until(() => home.ran('caskx') === 1, 'took');
    home.go();
    await until(() => runs(room, 'caskx') === 1, "the run's tool landed under the lease");
    const by = who === 'another conversation' ? { chat: 'cy', message: 'my' } : { chat: 'caskx', message: 'mine' };
    const one = { title: 'one' };
    home.edit('compositions/one.json', one, { by });
    await until(() => room.saved.files['compositions/one.json'] !== undefined, 'the write reached the room');
    const oneRev = room.applied.find((a) => a.changes.some((c) => c.file === 'compositions/one.json'))!.rev;
    // the asker is removed: the room cancels what it keeps for them, and refuses the run's changes from here on
    await room.core.asks.cancel(org, 'other');
    assert.equal(waits(room, ask.id), false);
    const two = { title: 'two' };
    home.edit('compositions/two.json', two, { by });
    await until(() => room.saved.files['compositions/two.json'] !== undefined, 'a write after the removal syncs');
    home.go();
    await until(() => {
      const chat = room.saved.files['chats/caskx.json'] as { messages: { code?: string }[] } | undefined;
      return !!chat?.messages.some((m) => m.code === 'ask/revoked');
    }, 'the run is fenced');
    for (let i = 0; i < 10; i++) await tick();
    for (const [f, v] of [
      ['one', one],
      ['two', two],
    ] as const) {
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, `compositions/${f}.json`), 'utf8')), v, `${f}: not reverted on the home`);
      assert.deepEqual(room.saved.files[`compositions/${f}.json`], v, `${f}: in the room`);
      assert.ok(!fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', `${f}.json`)), `${f}: not kept aside`);
    }
    const note = (room.saved.files['chats/caskx.json'] as { messages: { code?: string; commits?: { rev: number }[] }[] }).messages.find(
      (m) => m.code === 'ask/revoked',
    )!;
    assert.ok(!note.commits?.some((c) => c.rev === oneRev), `the ask's changes leave out that write (rev ${oneRev})`);
  });

// A file both the run and the person changed is never the person's alone: while the run's lease is lost, it is kept
// aside with the run's result, and what is written back is the room's with the person's edit, whichever came first.
for (const clock of ['stable', 'rollback', 'forward'])
  for (const first of ['the run', 'the person'] as const)
    test(`${clock}: ${first} changes a file first, the other after, once the run lost its lease: the run's part is kept aside, the person's stays`, async (t) => {
      const room = memoryRoom();
      const browser = sender(t, room);
      await until(() => browser.state === 'live', 'sender joins');
      const home = homeDevice(t, room, ['took', 'executed', 'late', clock]).start();
      await until(() => home.state === 'live', 'home joins');
      home.edit('compositions/shared.json', { title: 'shared' });
      await until(() => room.saved.files['compositions/shared.json'] !== undefined, 'the file is in the room');
      const ask = browser.ask('casks2', mac, { text: 'make a title' });
      await until(() => home.ran('casks2') === 1, 'took');
      home.go();
      await until(() => home.ran('casks2', 'executed') === 1 && runs(room, 'casks2') === 1, 'the tool landed');
      // the asker cancels: the run's lease is lost from here on
      assert.equal(browser.asks.abandon(ask.id), true);
      await until(() => !waits(room, ask.id), 'cancelled');
      for (let i = 0; i < 10; i++) await tick();
      // polled while the home, another process, writes the file: a read between its truncation and its bytes finds it
      // empty, and the next poll reads it whole
      const shared = (): Record<string, unknown> => {
        const text = fs.readFileSync(path.join(home.dir, 'compositions/shared.json'), 'utf8');
        return text ? (JSON.parse(text) as Record<string, unknown>) : {};
      };
      if (first === 'the run') {
        home.go();
        await until(() => home.ran('casks2', 'late') === 1 && shared().run === 'casks2', 'the run writes the file');
        home.edit('compositions/shared.json', { person: 'p' }, { merge: true });
        await until(() => shared().person === 'p', 'the person writes it after');
      } else {
        // cut off, so the person's edit is not in the room before the run writes over it
        home.partition();
        home.edit('compositions/shared.json', { person: 'p' }, { merge: true });
        await until(() => shared().person === 'p', 'the person writes the file');
        home.go();
        await until(() => home.ran('casks2', 'late') === 1 && shared().run === 'casks2', 'the run writes it after');
        home.heal();
        await until(() => home.state === 'live', 'home back');
      }
      for (let i = 0; i < 20; i++) await tick();
      assert.equal((room.saved.files['compositions/shared.json'] as { run?: string }).run, undefined, "the run's part never reaches the room");
      home.go();
      await until(() => {
        const chat = room.saved.files['chats/casks2.json'] as { messages: { code?: string }[] } | undefined;
        return !!chat?.messages.some((m) => m.code === 'ask/cancelled');
      }, 'the run is fenced');
      const want = { title: 'shared', person: 'p' };
      await until(() => (room.saved.files['compositions/shared.json'] as { person?: string }).person === 'p', "the person's edit reaches the room");
      assert.deepEqual(room.saved.files['compositions/shared.json'], want);
      assert.deepEqual(shared(), want, "the home keeps the person's edit");
      const aside = JSON.parse(fs.readFileSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', 'shared.json'), 'utf8'));
      assert.equal(aside.run, 'casks2', "the run's result is kept aside");
    });

test('a scan during a cancelled turn cannot turn an unrecorded tool write into a personal edit', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'joined');
  const home = homeDevice(t, room, ['took', 'executed', 'rollback']).start();
  await until(() => home.state === 'live', 'home joined');
  const f = 'compositions/shared.json';
  home.edit(f, { title: 'original' });
  await until(() => !!room.saved.files[f], 'base landed');
  const chat = 'cscan';
  const ask = browser.ask(chat, mac, { text: 'edit' });
  await until(() => home.ran(chat) === 1, 'took');
  home.go();
  await until(() => home.ran(chat, 'executed') === 1 && runs(room, chat) === 1, 'first tool landed');
  assert.ok(browser.asks.abandon(ask.id));
  await until(() => !waits(room, ask.id), 'cancelled');
  home.partition();
  fs.writeFileSync(path.join(home.dir, f), JSON.stringify({ title: 'original', forbidden: true }));
  home.edit(f, { personal: 1 }, { merge: true });
  await until(() => home.ran(f, 'edited') === 2, 'personal edit discovered the tool write');
  home.heal();
  home.go();
  await until(() => home.fenced.some((x) => x.ask === ask.id), 'fenced');
  await until(() => JSON.stringify(room.saved.files[f]).includes('"personal"'), 'personal field sent');
  assert.deepEqual(room.saved.files[f], { title: 'original', personal: 1 });
  assert.doesNotMatch(JSON.stringify(room.applied), /forbidden/);
  assert.ok(home.fenced.some((x) => x.review?.includes(f)));
  assert.equal(JSON.parse(fs.readFileSync(path.join(home.dir, '.moga', 'fenced', ask.id, f), 'utf8')).forbidden, true);
});

// Op set after cancellation: roll the child's clock back, tool write,
// personal edit, partition, heal, finish. Every seed includes both writers
// twice, with a randomized middle and a final personal edit before flush.
schedules('live fence monkey', async (seed, random, t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'joined');
  const home = homeDevice(t, room, ['took', 'executed', 'late', 'rollback']).start();
  await until(() => home.state === 'live', 'home joined');
  const f = 'compositions/shared.json';
  home.edit(f, { title: 'original' });
  await until(() => !!room.saved.files[f], 'base landed');
  const chat = 'csharedask';
  const ask = browser.ask(chat, mac, { text: 'edit' });
  await until(() => home.ran(chat) === 1, 'took');
  home.go();
  await until(() => home.ran(chat, 'executed') === 1 && runs(room, chat) === 1, 'first tool landed');
  assert.ok(browser.asks.abandon(ask.id));
  await until(() => !waits(room, ask.id), 'cancelled');
  home.go();
  await until(() => home.ran(chat, 'late') === 1, 'late tool');
  const messages = JSON.parse(fs.readFileSync(path.join(home.dir, 'chats', chat + '.json'), 'utf8')).messages;
  const message = messages.at(-1).id;
  assert.equal(messages.at(-1).role, 'agent');
  const expected = { title: 'original', personal: 0 };
  const choices = ['person', 'tool', 'cut', 'heal'];
  const ops = ['person', 'tool', ...Array.from({ length: 8 }, () => choices[Math.floor(random() * choices.length)]!), 'person', 'heal'];
  t.diagnostic(JSON.stringify({ seed, ops }));
  let count = 1;
  for (const op of ops) {
    if (op === 'cut') home.partition();
    else if (op === 'heal') home.heal();
    else {
      count++;
      if (op === 'person') expected.personal = count;
      home.edit(f, op === 'person' ? { personal: count } : { forbidden: count }, { merge: true, by: op === 'tool' ? { chat, message } : undefined });
      await until(() => home.ran(f, 'edited') === count, 'record ' + op);
    }
  }
  home.go();
  await until(() => home.fenced.some((x) => x.ask === ask.id), 'fenced');
  await until(() => JSON.stringify(room.saved.files[f]).includes('"personal"'), 'personal field sent');
  assert.deepEqual(room.saved.files[f], expected);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, f), 'utf8')), expected);
  assert.doesNotMatch(JSON.stringify(room.applied.flatMap((a) => a.changes.filter((c) => c.file === f))), /forbidden|csharedask/);
  const saved = JSON.parse(fs.readFileSync(path.join(home.dir, '.moga', 'fenced', ask.id, f), 'utf8'));
  assert.equal(saved.run, chat);
  assert.ok(saved.forbidden);
});

// A whole value the person set after the run changed it (a text file, a list without ids) holds the run's edit: it is
// never written back over the room's, so none of the run's edit reaches the room as the person's; the person's version
// is kept aside beside the run's. A field the person set over the run's is theirs, and written back.
test("a whole value the person set over the run's edit is kept aside, not written back; a field set over it is the person's", async () => {
  const history = await import('../ops/history.ts');
  const { personsEdits, setAside } = await import('../ops/live-fence.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-fence-'));
  try {
    const p = { dir, config: {} } as Parameters<typeof history.record>[0];
    const put = (f: string, v: unknown) => {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
    };
    const room = { 'TASTE.md': 'base\n', 'compositions/a.json': { title: 't', tags: ['x'] } };
    put('moga.json', { name: 'fence' });
    for (const [f, v] of Object.entries(room)) put(f, v);
    history.record(p, { author: { kind: 'person' }, op: 'start', message: 'start' });
    await new Promise((r) => setTimeout(r, 5));
    const run = { chat: 'cf', message: 'ask-f', historyHead: history.head(p)!.id, since: new Date().toISOString() };
    put('chats/cf.json', {
      id: 'cf',
      messages: [
        { id: 'ask-f', role: 'user' },
        { id: 'r1', role: 'agent' },
      ],
    });
    put('TASTE.md', 'base\nrun\n');
    put('compositions/a.json', { title: 'run', tags: ['x', 'run'] });
    history.record(p, { author: { kind: 'agent', surface: 'mcp', by: { chat: 'cf', message: 'r1' } }, op: 'files', message: 'the run' });
    const toolBody = history.head(p)!.tree['compositions/a.json']!;
    const person = { title: 'person', tags: ['x', 'run', 'p'], note: 'p' };
    put('TASTE.md', 'base\nrun\nperson\n');
    put('compositions/a.json', person);
    history.record(p, { author: { kind: 'person', surface: 'studio' }, op: 'edit', message: 'the person' });
    const { theirEdits } = await import('../ops/live-fence.ts');
    const files = Object.keys(room);
    const gap = { ...run, historyHead: 'missing' };
    assert.equal(theirEdits(p, gap, files).size, 0);
    assert.equal(personsEdits(p, gap, files).edits.size, 0);
    // A later personal edit must not hide the first tool write beyond the recent history window.
    for (let i = 0; i < 201; i++) {
      put('compositions/b.json', { i });
      history.record(p, { author: { kind: 'person' }, op: 'edit', message: 'another file' });
    }
    put('compositions/a.json', { ...person, last: true });
    history.record(p, { author: { kind: 'person' }, op: 'edit', message: 'another field' });
    assert.equal(theirEdits(p, run, files).size, 0);
    const local = { 'TASTE.md': 'base\nrun\nperson\n', 'compositions/a.json': { ...person, last: true } };
    const ask = { id: 'ask-f', chat: 'cf' };
    const kept = setAside(dir, ask, room, local, new Set(), personsEdits({ dir }, run, files));
    assert.deepEqual(kept.files.sort(), files.sort());
    assert.equal(kept.back['TASTE.md'], 'base\n', "the person's text holds the run's line: the room's stays");
    assert.deepEqual(
      kept.back['compositions/a.json'],
      { title: 'person', tags: ['x'], note: 'p', last: true },
      "the person's fields stay, the list they set whole does not",
    );
    assert.deepEqual(kept.person.sort(), files.sort());
    const aside = (f: string) => fs.readFileSync(path.join(dir, kept.dir, f), 'utf8');
    assert.equal(aside('person/TASTE.md'), 'base\nrun\nperson\n', "the person's version is kept aside");
    assert.deepEqual(JSON.parse(aside('person/compositions/a.json')), { ...person, last: true });
    assert.equal(aside('TASTE.md'), 'base\nrun\nperson\n', 'and what was on disk, as the run left it');
    fs.unlinkSync(history.objectFile(p, toolBody));
    const incomplete = personsEdits(p, run, files);
    assert.ok(incomplete.missing?.has('compositions/a.json'));
    assert.equal(incomplete.edits.has('compositions/a.json'), false);
    assert.ok(incomplete.whole.has('TASTE.md'), 'the other file still has a complete history');
    const restored = setAside(dir, { id: 'gap' }, room, local, new Set(), incomplete);
    assert.deepEqual(restored.back, room);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, restored.dir, 'compositions/a.json'), 'utf8')), local['compositions/a.json']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The person's last word on a held whole value is to delete the file: there is no version of theirs to keep aside.
test("a held whole value the person then deleted has no person's version", async () => {
  const history = await import('../ops/history.ts');
  const { personsEdits } = await import('../ops/live-fence.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-fence-'));
  try {
    const p = { dir, config: {} } as Parameters<typeof history.record>[0];
    const put = (f: string, v: string) => fs.writeFileSync(path.join(dir, f), v);
    put('moga.json', '{ "name": "fence" }\n');
    put('TASTE.md', 'base\n');
    history.record(p, { author: { kind: 'person' }, op: 'start', message: 'start' });
    await new Promise((r) => setTimeout(r, 5));
    const run = { chat: 'cd', message: 'ask-d', historyHead: history.head(p)!.id, since: new Date().toISOString() };
    fs.mkdirSync(path.join(dir, 'chats'));
    put(
      'chats/cd.json',
      JSON.stringify({
        id: 'cd',
        messages: [
          { id: 'ask-d', role: 'user' },
          { id: 'r1', role: 'agent' },
        ],
      }),
    );
    put('TASTE.md', 'base\nrun\n');
    history.record(p, { author: { kind: 'agent', surface: 'mcp', by: { chat: 'cd', message: 'r1' } }, op: 'files', message: 'the run' });
    put('TASTE.md', 'base\nrun\nperson\n');
    history.record(p, { author: { kind: 'person', surface: 'studio' }, op: 'edit', message: 'the person' });
    assert.ok(personsEdits({ dir }, run, ['TASTE.md']).whole.has('TASTE.md'), 'held: the whole value is kept aside');
    fs.rmSync(path.join(dir, 'TASTE.md'));
    history.record(p, { author: { kind: 'person', surface: 'studio' }, op: 'edit', message: 'the person deletes it' });
    assert.equal(personsEdits({ dir }, run, ['TASTE.md']).whole.has('TASTE.md'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A person's version kept aside whose object is gone from the history (pruned, never copied) leaves the file kept aside
// with no person's copy, and a fence that fails anyway still settles: the run's turn of work never waits forever.
test("a fenced run whose person's version is missing is still set aside, and setting it aside always settles", async () => {
  const { Fences, setAside } = await import('../ops/live-fence.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-fence-'));
  try {
    fs.writeFileSync(path.join(dir, 'TASTE.md'), 'base\nrun\nperson\n');
    const ask = { id: 'ask-m', chat: 'cm', home: { id: 'mac', name: 'Mac' }, input: { text: 'x' }, at: new Date().toISOString() };
    const room = { 'TASTE.md': 'base\n' };
    const local = { 'TASTE.md': 'base\nrun\nperson\n' };
    const missing = { edits: new Map(), whole: new Map([['TASTE.md', path.join(dir, 'no-such-object')]]) };
    const kept = setAside(dir, ask, room, local, new Set(), missing);
    assert.deepEqual(kept.files, ['TASTE.md']);
    assert.deepEqual(kept.person, [], 'no person copy for a missing object');
    assert.equal(kept.back['TASTE.md'], 'base\n');

    let chain = Promise.resolve();
    const copy = (over: Partial<ConstructorParameters<typeof Fences>[1]> = {}): ConstructorParameters<typeof Fences>[1] => ({
      queue: (fn) => void (chain = chain.then(fn).catch(() => {})),
      lock: async (fn) => fn(),
      changed: () => new Set(['TASTE.md']),
      shadow: () => room,
      read: () => local,
      unread: () => false,
      write: () => {},
      agree: () => {},
      wrote: () => {},
      persons: () => missing,
      ...over,
    });
    const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('Fences.set never settled')), 2000))]);
    const run = { chat: 'cm', message: 'ask-m', since: new Date().toISOString() };
    const fences = new Fences(dir, copy());
    await within(fences.set(ask, 'stale', [], run));
    assert.deepEqual(
      fences.aside.map((a) => a.files),
      [['TASTE.md']],
    );
    const failing = new Fences(
      dir,
      copy({
        read: () => {
          throw new Error('disk gone');
        },
      }),
    );
    await assert.rejects(within(failing.set(ask, 'stale', [], run)), /disk gone/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The ask's gate is its own turn's: a turn of the person's in the same chat on the home (while the ask waits behind
// it, or after the ask's turn ended but before its end reached the room, as when the home is offline) is never checked
// against the ask's lease, so it neither waits for the room nor is stopped.
test("the ask's gate belongs to its own turn: none for the person's turns in that chat, none once its turn ended", async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const go = gate();
  t.after(() => go.resolve());
  let offline = false;
  let socket!: Socket;
  const home = new LiveSync(project({}), 'agents', {
    device: mac,
    gather: 0,
    token: () => 'good',
    // offline: a socket that never opens
    connect: () => (offline ? { send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null } : (socket = room.connect('good'))),
    run: async () => {
      await go.promise;
    },
  });
  t.after(async () => {
    home.stop();
    await home.idle();
    fs.rmSync(home.dir, { recursive: true, force: true });
  });
  home.start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskg', mac, { text: 'make a title' });
  await until(() => home.asks.runs() !== undefined, 'the home runs it under a lease');
  assert.equal(home.asks.gate('caskg', 'a message of the person'), undefined, "the person's own turn in the chat has no gate");
  assert.equal(typeof home.asks.gate('caskg', ask.id), 'function', "the ask's own turn is gated");
  offline = true;
  socket.close();
  await until(() => home.state !== 'live', 'the home is cut off');
  go.resolve();
  await until(() => home.asks['running']?.complete === true, "the ask's turn ended");
  assert.ok(home.asks.runs(), 'its end is not told yet: it still runs here');
  assert.equal(home.asks.gate('caskg', ask.id), undefined, 'a turn after it has no gate, even under its id');
  assert.equal(home.asks.gate('caskg', 'a later message of the person'), undefined);
});

// The copy stops (the person switches account) after a run whose lease was lost ended, but before its fence took the
// lock: the fence waits for the copy to start again, and its files wait with it. Started again, the run's writes are
// set aside before anything is sent, never sent to the room as the person's change.
test('a run whose fence was put off by a stop is set aside when the copy starts again, before anything is sent', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const go = gate();
  t.after(() => go.resolve());
  const F = 'compositions/late.json';
  let home!: LiveSync;
  let armed = false;
  let held: ReturnType<typeof gate> | undefined;
  const reached = gate();
  home = new LiveSync(project({}), 'agents', {
    device: mac,
    gather: 0,
    token: () => 'good',
    connect: () => room.connect('good'),
    // once the run's end is told (no ask runs here), the next taker of the lock (the fence) waits for the test
    lock: async (fn) => {
      if (armed && !home.asks['running']) {
        armed = false;
        held = gate();
        reached.resolve();
        await held.promise;
      }
      return fn();
    },
    run: async () => {
      await go.promise;
      fs.mkdirSync(path.dirname(path.join(home.dir, F)), { recursive: true });
      fs.writeFileSync(path.join(home.dir, F), JSON.stringify({ title: 'the run’s' }) + '\n');
    },
  });
  t.after(async () => {
    home.stop();
    await home.idle();
    fs.rmSync(home.dir, { recursive: true, force: true });
  });
  home.start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskq', mac, { text: 'make a title' });
  await until(() => home.asks.runs() !== undefined, 'the home runs it under a lease');
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => home.asks.fencing(), 'the run lost its lease');
  armed = true;
  go.resolve();
  await reached.promise;
  // stopped between the fence's queueing and its lock
  home.stop();
  held!.resolve();
  await home.idle();
  assert.ok(fs.existsSync(path.join(home.dir, F)), 'a stopped copy writes nothing');
  home.start();
  await until(() => home.state === 'live', 'home joins again');
  for (let i = 0; i < 20; i++) await tick();
  assert.ok(!room.applied.some((a) => a.changes.some((c) => c.file === F)), 'the run’s write never reached the room as the person’s');
  await until(() => {
    const chat = room.saved.files['chats/caskq.json'] as { messages: { code?: string }[] } | undefined;
    return !!chat?.messages.some((m) => m.code === 'ask/cancelled');
  }, 'the run is fenced once the copy starts again');
  assert.equal(room.saved.files[F], undefined);
  assert.ok(!fs.existsSync(path.join(home.dir, F)), 'back to the room’s on the home');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, '.moga', 'fenced', ask.id, F), 'utf8')), { title: 'the run’s' }, 'kept aside');
});
