// Every file a project keeps is named by a row of live sync's table (ops/sync-kinds.ts), so a feature that adds a new
// kind of file has to say whether and how it syncs. Walks every example project, and one after operations that write
// the history, the library and media.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, jsonProject } from './helpers.ts';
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
  const dir = jsonProject();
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

test('only source package paths and project files can travel, never private or temporary files', () => {
  for (const f of [
    'packages/@moga/title/more/shape.tsx',
    'packages/@moga/title/data.json',
    'packages/@moga/title/fonts.css',
    'components/card.tsx',
    'presets/test.layer.tsx',
    'custom.tokens.json',
  ])
    assert.ok(syncedNow(f), f);
  for (const f of ['packages/@moga/title/media/font.WOFF2', 'packages/@moga/title/media/photo.jpg']) assert.ok(syncedBytes(f) && !syncedNow(f), f);
  for (const f of [
    'packages/test/card.tsx',
    'packages/@moga/no.path/card.tsx',
    'packages/@moga/title/.env',
    'packages/@moga/title/.env.json',
    'packages/@moga/title/private.key',
    'packages/@moga/title/../../card.tsx',
    'packages/@moga/title\\card.tsx',
    'packages/@moga/title/node_modules/pkg/token.js',
    'packages/@moga/title/.git/config.json',
    'packages/@moga/title/.build/component.js',
    'packages/@moga/title.importing-21/card.tsx',
    'presets/temp.tsx',
    'presets/../card.layer.tsx',
    'components/.local.tsx',
    'components/card.tsx.partial',
    '.env.tokens.json',
    'hub.json',
    'secret.json',
    'components/my-card/.env',
    'library/.env.local',
    'media/.env',
  ])
    assert.ok(!syncedNow(f) && !syncedBytes(f), f);
});

test("a chat ask's result kept aside on its home (.moga/) never leaves the computer: not live, not in a cloud save", async () => {
  const { leftOut, manifestOf } = await import('../ops/cloud.ts');
  const rel = '.moga/fenced/ask-1/chats/c1.json';
  assert.equal(syncKind(rel)?.when, 'local', rel);
  assert.ok(!syncedNow(rel) && !syncedBytes(rel), rel);
  assert.equal(leftOut(rel), true, 'an upload leaves it out');
  assert.equal(leftOut('.moga', true), true, 'and its folder');
  const dir = jsonProject();
  fs.mkdirSync(path.join(dir, '.moga/fenced/ask-1/chats'), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), '{}');
  assert.equal(manifestOf(dir, 'kept-aside').manifest.files[rel], undefined, 'a private save leaves it out');
});
