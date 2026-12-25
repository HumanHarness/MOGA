// The pages a composition still in JSON is drawn with in the web version (ops/json-as-tsx.ts), kept in the project's
// out/ under a name of their content: a tab closed while the folder was being stored leaves part of it (#2236).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Project } from '../ops/project.ts';
import { jsonAsTsx } from '../ops/json-as-tsx.ts';
import { folderFiles } from '../ops/packages.ts';

test('pages stored in part are made whole when they are drawn again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-json-pages-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Pages', lang: 'en', format: '2.0', compositionFiles: true }));
  const code = (id: string, colour: string) => ({
    id,
    type: 'code',
    start: 0,
    duration: 1,
    x: 0,
    y: 0,
    w: 320,
    h: 180,
    html: `<p style="color:${colour}">${id}</p>`,
  });
  const meta = { width: 320, height: 180, fps: 30, duration: 1, background: '#000000' };
  fs.writeFileSync(path.join(dir, 'compositions/film.json'), JSON.stringify({ version: 2, meta, elements: [code('one', 'red'), code('two', 'blue')] }));
  const p = new Project(dir);
  await jsonAsTsx(p, 'film', null);
  const kept = path.join(dir, 'out/engine/pages');
  const whole = folderFiles(kept);
  const names = Object.keys(whole);
  assert.ok(names.length > 1, names.join());
  fs.rmSync(path.join(kept, names[0]!));
  fs.truncateSync(path.join(kept, names[1]!), 3);
  await jsonAsTsx(p, 'film', null);
  assert.deepEqual(folderFiles(kept), whole);
});
