import { spawnSync } from 'node:child_process';
import path from 'node:path';
// Every operation declaring a write needs a decision. Paths below exercise a representative output
// per family, not a claim to have called every operation. Actual writes are checked separately.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { agreedFile, copyFile, copyRecord, readAgreed, readCopy } from '../ops/live-owner.ts';
import { test } from 'node:test';
import { PROJECT_WRITES } from '../ops/cloud-sync.ts';
import { manifestOf } from '../ops/cloud.ts';
import { livePaths } from '../ops/live-files.ts';
import { registry } from '../ops/registry.ts';
import { syncKind, SYNC_KINDS, syncedBytes, syncedNow } from '../ops/sync-kinds.ts';
import { other, outputs, remaining, sampleHash } from './collaboration-operations.ts';
import { project } from './live-room.ts';

test('every registry operation has a sync decision, including calls without an openWorld hint', () => {
  const decisions = [...Object.values(outputs), ...Object.values(other), ...Object.values(remaining)].flatMap((s) => s.split(' '));
  assert.deepEqual(decisions.sort(), registry.operations.map((op) => op.name).sort(), 'review collaboration-operations.ts for new or renamed operations');
});

test('every declared writer has exactly one sync decision', () => {
  const decisions = Object.values({ ...outputs, ...other }).flatMap((s) => s.split(' '));
  const current = new Set([...Object.values(outputs), other['private save history']].flatMap((s) => s.split(' ')));
  const auto = registry.operations.filter((op) => op.writes && !op.mutates && current.has(op.name));
  assert.deepEqual([...PROJECT_WRITES].sort(), auto.map((op) => op.name).sort(), 'review CLI auto sync for project writes');
  const writers = registry.operations.filter((op) => op.mutates || op.writes).map((op) => op.name);
  assert.deepEqual(decisions.sort(), writers.sort(), 'classify new writers and remove stale decisions in collaboration-operations.ts');
});

test('every live kind reaches the correct scanner and a full private save', () => {
  const samples = [...Object.keys(outputs), 'cover.webp README.md rules/story.md skills/story/SKILL.md styles/blue/STYLE.md textures/a.png'].flatMap((s) =>
    s.split(' '),
  );
  const dir = project(Object.fromEntries(samples.map((rel) => [rel, '{}'])));
  const documents = new Set(livePaths(dir, syncedNow));
  const bytes = new Set(livePaths(dir, syncedBytes));
  const { manifest } = manifestOf(dir, 'coverage');
  const missing = new Set(SYNC_KINDS.filter((k) => k.when === 'live'));
  for (const rel of samples) {
    const kind = syncKind(rel);
    assert.ok(kind && kind.when === 'live', rel);
    missing.delete(kind);
    assert.equal(documents.has(rel), kind.read !== 'bytes', rel);
    assert.equal(bytes.has(rel), kind.read === 'bytes', rel);
    assert.equal(manifest.files[rel]?.sha256, 'sha256-' + sampleHash, rel);
  }
  assert.deepEqual(
    [...missing].map((k) => k.what),
    [],
    'add a sample path for every live rule',
  );
});

test('the native sender lock and fenced files stay on the device', () => {
  const local = ['.moga/sync.lock', '.moga/fenced/ask/chats/chat.json'];
  const dir = project({ 'moga.json': {}, ...Object.fromEntries(local.map((f) => [f, '{}'])) });
  const { manifest } = manifestOf(dir, 'coverage');
  for (const f of local) {
    assert.ok(!livePaths(dir, syncedNow).includes(f) && !livePaths(dir, syncedBytes).includes(f));
    assert.equal(manifest.files[f], undefined);
  }
});

test('a lease on first join survives a crash before the delayed agreement is saved', async () => {
  const room = crypto.randomUUID();
  const base = { rev: 1, files: { 'moga.json': { name: 'Test' } } };
  const active = { ask: 'ask-one', epoch: 1, chat: 'chat', message: 'ask-one', since: new Date().toISOString() };
  const record = copyRecord(
    room,
    async (file, text) => {
      if (file === copyFile(room)) assert.deepEqual(readAgreed(agreedFile(room)), base);
      fs.writeFileSync(file, text);
    },
    () => false,
    () => base,
  );
  await record.keep({ id: 'copy-one', seq: 1, active });
  assert.deepEqual(readCopy(copyFile(room))?.active, active);
  assert.deepEqual(readAgreed(agreedFile(room)), base);
});

test('a refused rename and SIGKILL cannot truncate an active copy or its agreement', () => {
  const room = crypto.randomUUID();
  const active = { ask: 'ask-one', epoch: 1, chat: 'chat', message: 'ask-one', since: new Date().toISOString() };
  const copy = { id: 'copy-one', seq: 1, active };
  fs.mkdirSync(path.dirname(copyFile(room)), { recursive: true });
  for (const [file, value] of [
    [copyFile(room), copy],
    [agreedFile(room), { rev: 1, files: {} }],
  ] as const) {
    fs.writeFileSync(file, JSON.stringify(value));
    const r = spawnSync(process.execPath, [
      '--input-type=module',
      '-e',
      `
 import fs from 'node:fs';
 import { writeFileAtomic } from './ops/write-atomic.ts';
 const file=process.argv[1],write=fs.writeFileSync;
 let attempts=0;
 fs.renameSync=()=>{attempts++;throw Object.assign(new Error('busy'),{code:'EPERM'})};
 fs.writeFileSync=(f,...args)=>{if(f===file){fs.openSync(file,'w');process.kill(process.pid,'SIGKILL')}return write(f,...args)};
 try{writeFileAtomic(file,'{}',{durable:true})}catch(e){if(e.code==='EPERM'&&attempts===6)process.kill(process.pid,'SIGKILL');throw e}
 `,
      file,
    ]);
    assert.equal(r.signal, 'SIGKILL', r.stderr.toString());
    assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(value));
  }
  assert.deepEqual(readCopy(copyFile(room)), copy);
});
test('an unreadable ownership record never starts a fresh sender', () => {
  const file = copyFile(crypto.randomUUID());
  fs.mkdirSync(path.dirname(file), { recursive: true });
  assert.equal(readCopy(file), null);
  for (const body of ['', '{', '{}', '{"id":"copy-one","seq":0,"active":{}}']) {
    fs.writeFileSync(file, body);
    assert.throws(() => readCopy(file));
  }
});
