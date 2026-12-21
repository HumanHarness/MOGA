// An interrupted turn shares a file with later personal edits and may leave files with no proven writer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Project } from '../ops/project.ts';
import { around } from '../ops/history.ts';
import { memoryRoom } from './live-room.ts';
import { interruptSave, askState, homeDevice, mac, runs, sender, shown, until } from './live-ask-devices.ts';
import { schedules } from './collaboration-seeds.ts';

for (const at of ['executed', 'written'] as const) test('unknown ask after crash at ' + at, (t) => crashCreate(t, at, false));

for (const marker of ['legacy', 'gap'] as const)
  test('shared edits stay recoverable without a history boundary: ' + marker, (t) => crashCreate(t, 'written', false, marker));

schedules('crash, create and restart with a new process', async (_, random, t) => {
  const interrupt = random() < 0.8;
  const scanMine = random() < 0.5;
  const at = (['executed', 'late', 'written'] as const)[Math.floor(random() * 3)]!;
  t.diagnostic(JSON.stringify({ at, scanMine, interrupt }));
  await crashCreate(t, at, scanMine, interrupt ? 'skew' : 'normal');
});

async function crashCreate(t: TestContext, at: 'executed' | 'late' | 'written', scanMine: boolean, marker: 'skew' | 'normal' | 'legacy' | 'gap' = 'skew') {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took', 'executed', 'late', 'written']).start();
  await until(() => home.state === 'live', 'home joins');
  const shared = 'compositions/shared.json';
  home.edit(shared, { title: 'original' });
  await until(() => !!room.saved.files[shared], 'shared file landed');
  const ask = browser.ask('caskg', mac, { text: 'make a title' });
  await until(() => home.ran('caskg') === 1, 'took');
  home.go();
  await until(() => runs(room, 'caskg') === 1, 'the tool landed under the lease');
  home.partition();
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live' && shown(browser, 'caskg').at(-1)?.status === 'error', 'the sender sees the outcome in doubt');
  assert.deepEqual(browser.asks.takeBack('caskg'), [], 'a taken ask is never handed back');
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => askState(room, ask.id) === 'unknown', 'given up: unknown, something landed under it');

  home.edit('compositions/offline.json', { personal: true });
  await until(() => home.ran('compositions/offline.json', 'edited') === 1, 'offline personal edit saved');
  if (at === 'written') {
    home.go();
    await until(() => home.ran('caskg', 'late') === 1, 'the cut-off tool edits the shared file');
    home.edit(shared, { person: 1 }, { merge: true });
    await until(() => home.ran(shared, 'edited') === 2, 'the person edits the same file');
    fs.writeFileSync(path.join(home.dir, 'compositions/late.json'), '{"stale":true}');
    home.go();
    await until(() => home.ran('caskg', 'written') === 1, 'reply saved');
  }
  const stale = 'compositions/unrecorded.json';
  if (at === 'late') {
    home.go();
    await until(() => home.ran('caskg', 'late') === 1, 'cut after the last tool');
  }
  if (at === 'executed') fs.writeFileSync(path.join(home.dir, shared), '{"title":"original","stale":true}');
  if (at !== 'written') fs.writeFileSync(path.join(home.dir, stale), '{"stale":true}');
  await home.kill();
  if (marker !== 'normal') interruptSave(home.dir, marker);
  const mine = 'compositions/mine.json';
  const recorded = 'compositions/recorded.json';
  // This operation also discovers the tool's uncommitted write as 'outside'.
  const create = () => fs.writeFileSync(path.join(home.dir, mine), '{"personal":true}');
  if (scanMine) create();
  const author = at === 'late' ? { kind: 'agent' as const, session: 'other' } : { kind: 'person' as const, surface: 'studio' };
  await around(new Project(home.dir), { author, op: 'edit', message: 'create' }, () => fs.writeFileSync(path.join(home.dir, recorded), '{"independent":true}'));
  if (!scanMine) create();
  // A separate local conversation and a later turn in this very chat
  const chatFile = path.join(home.dir, 'chats/caskg.json');
  const chat = JSON.parse(fs.readFileSync(chatFile, 'utf8'));
  chat.messages.push({ id: 'personal', role: 'user', text: 'later' });
  fs.writeFileSync(chatFile, JSON.stringify(chat));
  fs.writeFileSync(path.join(home.dir, 'chats/other.json'), JSON.stringify({ id: 'other', messages: [] }));
  home.heal();
  home.start();
  await until(() => home.state === 'live', 'back');
  home.edit('compositions/personal.json', { mine: true });
  await until(() => !!room.saved.files['compositions/personal.json'], 'personal edit lands');
  await until(() => !!room.saved.files['compositions/offline.json'], 'offline personal edit lands');
  await until(() => !!room.saved.files[recorded], 'an independently committed creation lands');
  assert.deepEqual(room.saved.files[recorded], { independent: true });
  if (at === 'executed') {
    assert.deepEqual(room.saved.files[shared], { title: 'original' });
    assert.doesNotMatch(JSON.stringify(room.applied), /stale/);
  }
  if (at !== 'written') {
    for (const f of [stale, mine]) {
      assert.equal(room.saved.files[f], undefined);
      const entry = home.fenced.find((x) => x.ask === ask.id);
      assert.ok(entry);
      assert.ok(entry.review?.includes(f), 'explicitly identify the files whose writer is unknown');
      assert.equal(fs.readFileSync(path.join(home.dir, entry.dir, f), 'utf8'), f === mine ? '{"personal":true}' : '{"stale":true}');
    }
    await home.kill();
    const markerFile = path.join(home.dir, '.moga/fence-review', ask.id, ask.chat, mine);
    fs.writeFileSync(markerFile, '{'); // no JSON body can be trusted across a crash
    home.start();
    await until(() => home.state === 'live', 'second restart');
    assert.ok(home.fenced.find((x) => x.ask === ask.id)?.review?.includes(mine), 'review survives second restart');
    const { syncOverview } = await import('../ops/sync-state.ts');
    const status = () =>
      syncOverview({
        liveSync: { room: 'agents', rev: 1, state: 'live', fenced: home.fenced },
        auto: false,
        signedIn: true,
        project: null,
        snapshot: null,
        last: null,
        syncing: false,
      });
    assert.equal(status().state, 'review');
    await home.kill();
    const folder = path.join(home.dir, '.moga', 'fenced', ask.id);
    for (const file of home.fenced.flatMap((entry) => entry.review ?? [])) {
      fs.renameSync(path.join(folder, file), path.join(home.dir, '.moga', path.basename(file)));
    }
    home.start();
    await until(() => home.state === 'live', 'reviewed copies moved away');
    assert.equal(status().state, 'synced');
    assert.ok(!fs.existsSync(markerFile));
    assert.doesNotMatch(JSON.stringify(room.applied), /unrecorded.json|mine.json|fence-review/);
  }
  if (at === 'written') {
    if (marker === 'legacy' || marker === 'gap') {
      assert.deepEqual(room.saved.files[shared], { title: 'original' });
      const entry = home.fenced.find((x) => x.ask === ask.id);
      assert.ok(entry);
      assert.ok(entry.review?.includes(shared));
      assert.partialDeepStrictEqual(JSON.parse(fs.readFileSync(path.join(home.dir, entry.dir, shared), 'utf8')), { person: 1, run: 'caskg' });
    } else {
      await until(() => JSON.stringify(room.saved.files[shared]).includes('"person"'), 'the personal part arrived');
      assert.deepEqual(room.saved.files[shared], { title: 'original', person: 1 });
    }
    assert.equal(room.saved.files['compositions/late.json'], undefined);
    assert.ok(fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions/late.json')));
    assert.ok(fs.existsSync(path.join(home.dir, mine)));
    await until(() => !!room.saved.files[mine], 'a new file created after the crash syncs');
    assert.deepEqual(room.saved.files[mine], { personal: true });
  }
  await until(() => !!room.saved.files['chats/other.json'] && !!room.saved.files['chats/caskg.json'], 'personal conversations arrive');
  assert.partialDeepStrictEqual(room.saved.files['chats/caskg.json'], { engine: 'claude', messages: [{ id: 'personal', text: 'later' }] });
  assert.doesNotMatch(JSON.stringify(room.applied), /done by |"running"/);
  assert.equal(askState(room, ask.id), 'unknown');
  assert.equal(runs(room, 'caskg'), 1);
  assert.ok(fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'chats/caskg.json')));
}
