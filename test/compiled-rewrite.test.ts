// Opening a project rewrites a document that names media by path so it names them by id (media-ids.ts). The compiled
// composition must stay the same value across that rewrite: a bake pins what it compiled and refuses to capture when
// compiling again gives another value ("composition changed before capture"), so the first bake of a copied example failed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';

const copy = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-rewrite-'));
  fs.cpSync(path.resolve(import.meta.dirname, '../examples/sample'), dir, { recursive: true });
  return dir;
};

test('a composition rewritten to name its media by id compiles to the same value again', (t) => {
  const dir = copy();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'compositions/moga-promo.json');
  assert.match(fs.readFileSync(file, 'utf8'), /"media\/launch-sequence\.mp3"/);
  const { project } = createContext(dir);
  const first = project.compiled({ composition: 'moga-promo' });
  assert.match(fs.readFileSync(file, 'utf8'), /"media:launch-sequence"/);
  assert.equal(project.compiled({ composition: 'moga-promo' }), first);
});

test('an edit after the rewrite still compiles again', (t) => {
  const dir = copy();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'compositions/moga-promo.json');
  const { project } = createContext(dir);
  const first = project.compiled({ composition: 'moga-promo' });
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.meta.duration = (doc.meta.duration ?? 1) + 1;
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  assert.notEqual(project.compiled({ composition: 'moga-promo' }), first);
});
