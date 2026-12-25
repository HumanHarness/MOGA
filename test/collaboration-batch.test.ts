// #1619. Cross-file undo and redo are one step, even across a crash or an answer lost in transit.
import { FORMAT } from '../core/format-version.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test, after } from 'node:test';
import * as history from '../ops/history.ts';
import { cloudSave } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { Project } from '../ops/project.ts';
import { member, ready, until } from './collaboration-member.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, project } from './live-room.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-batch-'));
process.env.MOGA_HOME = home;
after(() => fs.rmSync(home, { recursive: true, force: true }));

const languages = ['en', 'ja'];
const messages = (lang: string, revision: string) => ({ label: lang + revision, title: lang + revision });

// An editor saves both translations in a single turn. The registry applies its inverse.
function batch(p: Project, revision: string) {
  return history.exclusive(p, () => {
    for (const lang of languages) p.putMessages(lang, messages(lang, revision));
    return history.checkpoint(p);
  });
}

schedules(
  'a multi-file reversal survives a lost reply and replay after a peer edit',
  async (seed, random, t) => {
    const shortLog = seed % 2 === 0;
    const op = (seed - 1) % 4 < 2 ? 'undo' : 'redo';
    const room = memoryRoom('owner', shortLog ? 1 : undefined, 'org_team');
    const a = member(t, room, 'A', true);
    await ready(room, [a], 1);
    const b = member(t, room, 'B');
    const pair = [a, b];
    await ready(room, pair, 1);
    const p = a.ctx.project;
    await batch(p, 'initial');
    await ready(room, pair, 2);
    const id = await batch(p, 'edited');
    await ready(room, pair, 3);
    if (op === 'redo') {
      await a.run('undo');
      await ready(room, pair, 4);
    }
    const base = room.saved.rev;
    const revision = op === 'undo' ? 'initial' : 'edited';
    const peer = languages[Math.floor(random() * 65536) % 2];
    const title = random() < 0.5 ? peer + revision : 'peer';
    const deliverPeer = !shortLog && random() > 0.6;
    t.diagnostic(JSON.stringify({ op, shortLog, peer, title, deliverPeer }));
    a.hold(true);
    await a.run(op);
    await until(pair, () => a.up.length === 1);
    assert.equal(history.head(p)?.[op === 'undo' ? 'undoes' : 'redoes'], id);
    assert.equal(history.head(p)?.changes.length, 2);
    await b.run('put_strings', { lang: peer, strings: { title } });
    await ready(room, [b], base + 1);
    await until(pair, () => a.down.length === 1);
    if (deliverPeer) {
      a.down.shift()!();
      await ready(room, pair, base + 1);
    }
    a.up.shift()!();
    await ready(room, [b], base + 2);
    await until(pair, () => a.down.length === (deliverPeer ? 1 : 2));
    assert.ok(a.pending);
    assert.equal(room.applied.at(-1)?.dropped, 1);
    room.restart();
    a.restart();
    a.hold(false);
    await ready(room, pair, base + 2);
    assert.equal(room.joins.at(-1), shortLog ? 'state' : 'catchup');
    assert.equal(a.pending, undefined);
    const beforeReplay = history.head(p)?.id;
    a.replay();
    const cold = member(t, room, 'C');
    const all = [a, b, cold];
    const check = async (rev: number, value: string) => {
      await ready(room, all, rev);
      for (const lang of languages) {
        const expected = messages(lang, value);
        if (lang === peer) expected.title = title;
        assert.deepEqual(room.saved.files['locales/' + lang + '.json'], expected);
        for (const x of all) assert.deepEqual(x.ctx.project.messages(lang), expected);
      }
    };
    await check(base + 2, revision);
    assert.equal(history.head(p)?.id, beforeReplay);
    await a.run(op === 'undo' ? 'redo' : 'undo');
    await check(base + 3, op === 'undo' ? 'edited' : 'initial');
    assert.equal(room.applied.at(-1)?.changes.length, 3);
  },
  4,
);

// Exit without running finally, after the first replacement or after appending the complete history line.
const interrupt = `
import fs from 'node:fs';
import {Project} from './ops/project.ts';
import * as history from './ops/history.ts';
const p = new Project(process.argv[1]);
const rename = fs.renameSync, append = fs.appendFileSync;
fs.renameSync = (from, to) => {
  rename(from, to);
  if (process.argv[2] === 'partial' && (String(from).endsWith('.moga-tmp') || String(to).endsWith('.moga-tmp'))) process.exit(91);
};
fs.appendFileSync = (file, ...args) => {
  append(file, ...args);
  if (String(file).endsWith('commits.jsonl')) process.exit(92);
};
if (process.argv[2]==='cleanup') {
  const rm=fs.rmSync;
  fs.rmSync=(file,options)=>{
    const staged=String(file).endsWith('.moga-tmp') && fs.existsSync(file);
    rm(file,options);
    if(staged) process.exit(93);
  };
  await history.checkpointLocked(p);
} else await history.exclusive(p, () => history.undo(p,{ kind: 'person' }));
`;

function crash(dir: string, cut: string) {
  const died = spawnSync(process.execPath, ['--input-type=module', '-e', interrupt, dir, cut], {
    encoding: 'utf8',
    cwd: path.resolve(import.meta.dirname, '..'),
    timeout: 15000,
  });
  assert.equal(died.status, cut === 'committed' ? 92 : cut === 'cleanup' ? 93 : 91, died.stderr);
  fs.utimesSync(path.join(dir, 'history', 'lock'), 0, 0);
}

for (const cut of ['partial', 'external', 'committed'])
  test('reopen a multi-file undo after process exit: ' + cut, async (t) => {
    const dir = project({ 'moga.json': { name: 'Test', format: FORMAT, lang: 'zh' } });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const p = new Project(dir);
    await history.checkpointLocked(p);
    await batch(p, 'initial');
    const id = await batch(p, 'edited');
    const committed = cut === 'committed';
    crash(dir, committed ? 'committed' : 'partial');
    assert.deepEqual(p.messages('en'), messages('en', 'initial'));
    assert.deepEqual(p.messages('ja'), messages('ja', committed ? 'initial' : 'edited'));
    if (cut === 'external') {
      p.putMessages('en', messages('en', 'external'));
      // Coincidentally the second file has the proposed bytes, but this process never replaced it.
      p.putMessages('ja', messages('ja', 'initial'));
      crash(dir, 'cleanup');
    }
    if (cut === 'partial') {
      const alias = path.join(home, 'alias');
      fs.symlinkSync(dir, alias, 'junction');
      const ctx = createContext(alias);
      t.after(async () => {
        await ctx.renderer.close();
        fs.unlinkSync(alias);
      });
      await registry.run('list_strings', { lang: 'en' }, ctx);
      assert.deepEqual(ctx.project.messages('en'), messages('en', 'edited'));
    }
    const reopened = new Project(dir);
    await history.checkpointLocked(reopened);
    assert.deepEqual(reopened.messages('en'), messages('en', cut === 'external' ? 'external' : committed ? 'initial' : 'edited'));
    assert.deepEqual(reopened.messages('ja'), messages('ja', cut === 'partial' ? 'edited' : 'initial'));
    assert.deepEqual(fs.readdirSync(path.join(dir, 'locales')).sort(), ['en.json', 'ja.json']);
    if (committed) assert.equal(history.stacks(reopened).undone.at(-1)?.id, id);
    else if (cut === 'partial') assert.equal(history.head(reopened)?.id, id);
    else
      assert.deepEqual(
        history.head(reopened)?.changes.map((c) => c.path),
        ['locales/en.json', 'locales/ja.json'],
      );
  });

test('interrupted deletion recovers both files without following a substituted directory', async (t) => {
  const dir = project({ 'moga.json': { name: 'Test', format: FORMAT, lang: 'zh' } });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = new Project(dir);
  await history.checkpointLocked(p);
  const id = await batch(p, 'edited');
  crash(dir, 'partial');
  assert.deepEqual(p.messages('en'), {});
  const locales = path.join(dir, 'locales');
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-elsewhere-'));
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }));
  fs.renameSync(locales, locales + '.old');
  fs.symlinkSync(elsewhere, locales, 'junction');
  await assert.rejects(history.checkpointLocked(p), /changed on disk/);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  fs.unlinkSync(locales);
  fs.renameSync(locales + '.old', locales);
  assert.equal(await history.checkpointLocked(p), id);
  for (const lang of languages) assert.deepEqual(p.messages(lang), messages(lang, 'edited'));
  assert.deepEqual(fs.readdirSync(locales).sort(), ['en.json', 'ja.json']);
});

for (const cut of ['partial', 'committed'])
  test('live sync after a process exit and a peer change: ' + cut, async (t) => {
    const room = memoryRoom('owner', undefined, 'org_team');
    const a = member(t, room, 'A', true);
    await ready(room, [a], 1);
    const b = member(t, room, 'B');
    await ready(room, [a, b], 1);
    const p = a.ctx.project;
    await batch(p, 'initial');
    await ready(room, [a, b], 2);
    const id = await batch(p, 'edited');
    await ready(room, [a, b], 3);
    a.sync.stop();
    crash(a.dir, cut);
    await b.run('put_strings', { lang: 'en', strings: { title: 'peer' } });
    await ready(room, [b], 4);
    a.restart();
    const committed = cut === 'committed';
    const rev = committed ? 5 : 4;
    await ready(room, [a, b], rev);
    const all = [a, b, member(t, room, 'C')];
    await ready(room, all, rev);
    for (const lang of languages) {
      const expected = messages(lang, committed ? 'initial' : 'edited');
      if (lang === 'en') expected.title = 'peer';
      assert.deepEqual(room.saved.files['locales/' + lang + '.json'], expected);
      for (const x of all) assert.deepEqual(x.ctx.project.messages(lang), expected);
    }
    assert.equal(history.stacks(p)[committed ? 'undone' : 'done'].at(-1)?.id, id);
  });

test('the first cloud save after a crash measures recovered files and keeps an identical rewrite', async (t) => {
  const dir = project({ 'moga.json': { name: 'Test', format: FORMAT, lang: 'zh' } });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = new Project(dir);
  await history.checkpointLocked(p);
  const initial = await batch(p, 'initial');
  const edited = await batch(p, 'edited');
  crash(dir, 'partial');
  // Replacing the first file with the exact bytes of the inverse is still an external edit.
  const en = path.join(dir, 'locales/en.json');
  fs.copyFileSync(en, en + '.other');
  fs.renameSync(en + '.other', en);
  process.env.MOGA_HUB_TOKEN = 'local-test';
  process.env.MOGA_HUB_URL = 'https://test.invalid';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/v1/projects')) return Response.json({ id: 'local-test' });
    if (url.endsWith('/chunks/missing')) return Response.json({ missing: [] });
    assert.ok(url.endsWith('/snapshots'), url);
    const files = JSON.parse(String(init.body)).manifest.files;
    assert.equal(files['locales/en.json'].sha256, 'sha256-' + history.get(p, initial).tree['locales/en.json']);
    assert.equal(files['locales/ja.json'].sha256, 'sha256-' + history.get(p, edited).tree['locales/ja.json']);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'locales')).sort(), ['en.json', 'ja.json']);
    return Response.json({ error: 'checked local manifest' }, { status: 400 });
  });
  await assert.rejects(cloudSave(dir, 'Test'), /checked local manifest/);
});
