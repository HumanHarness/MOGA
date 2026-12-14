// Every file a project keeps is named by a row of live sync's table (ops/sync-kinds.ts), so a feature that adds a new
// kind of file has to say whether and how it syncs. Walks every example project, and one after operations that write
// the history, the library and media.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, tmpProject } from './helpers.ts';
import { syncKind, syncedBytes, syncedNow } from '../ops/sync-kinds.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { patchJson } from './patch-json.ts';

function files(dir: string, rel = ''): string[] {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? files(dir, r) : [r];
  });
}
const unnamed = (dir: string) => files(dir).filter((f) => !syncKind(f));

test('every file of every example project is named by a row', () => {
  const examples = fs
    .readdirSync(path.join(REPO, 'examples'), { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(REPO, 'examples', e.name, 'moga.json')));
  assert.ok(examples.length > 3);
  for (const e of examples) assert.deepEqual(unnamed(path.join(REPO, 'examples', e.name)), [], e.name);
});

test('every file operations write is named by a row', async () => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await registry.run('import_file', { name: 'dot.png', data: png }, ctx);
  await patchJson((o, i, c) => registry.run(o, i, c), { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'Synced' }] }, ctx);
  assert.deepEqual(unnamed(dir), []);
});

test('documents sync now; renders, caches and the lock never', () => {
  for (const f of ['moga.json', 'compositions/main.json', 'locales/en.json', 'components/stat-tile/component.tsx', 'TASTE.md']) assert.ok(syncedNow(f), f);
  for (const f of ['out/main.mp4', 'components/stat-tile/.build/x.js', 'history/lock/owner', 'media/clip.mp4.partial'])
    assert.equal(syncKind(f)?.when, 'local', f);
  for (const f of ['library/media.json', 'descriptions.json']) assert.ok(syncedNow(f), f);
  for (const f of ['media/clip.mp4', 'library/dot.png', 'cover.png']) assert.ok(syncedBytes(f) && !syncedNow(f), f);
  assert.equal(syncKind('history/commits.jsonl')?.when, 'local', "each copy keeps its own history; another device's change is a synced commit");
  assert.ok(syncedNow('chats/c1.json'), 'conversations sync');
  assert.equal(syncKind('chats/c1.context')?.when, 'local', "an API conversation's context stays where it ran");
});

test('only content-addressed branch files go live, including records as exact text', () => {
  const hash = 'a'.repeat(64);
  for (const rel of [`.branches/records/${hash}.json`, `.branches/objects/${hash}.txt`]) {
    assert.ok(syncedNow(rel), rel);
    assert.equal(syncKind(rel)?.read, 'text');
  }
  for (const rel of ['.branches/records/current.json', '.branches/private.txt', `.branches/objects/${hash}.txt.tmp`, `history/branches/${hash}.json`])
    assert.equal(syncKind(rel)?.when, 'local', rel);
});
