// Hearing the project's folder (ops/live-sync.ts writes.watch): every file saved in it reaches live sync, whatever wrote
// it, also in a folder that was put in place by a rename or deleted and made again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writes } from '../ops/live-sync.ts';

test('a file saved in a folder that was replaced whole (a package put in place) is still heard, and so is one saved in the gap', async () => {
  // Linux's recursive fs.watch stops reporting what happens in a folder put in place by a rename or made again
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-watch-'));
  const at = (f: string) => path.join(dir, f);
  fs.mkdirSync(at('components/chip'), { recursive: true });
  fs.writeFileSync(at('components/chip/component.js'), 'one');
  const heard = new Set<string>();
  const stop = writes.watch(dir, (abs) => heard.add(path.relative(dir, abs)));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const hears = async (f: string) => {
    for (let k = 0; k < 40 && !heard.has(f); k++) await wait(25);
    return heard.has(f);
  };
  await wait(50);
  // a package installed: the new folder renamed over the old one
  fs.mkdirSync(at('components/next'));
  fs.writeFileSync(at('components/next/component.js'), 'two');
  fs.renameSync(at('components/chip'), at('components/prev'));
  fs.renameSync(at('components/next'), at('components/chip'));
  fs.rmSync(at('components/prev'), { recursive: true });
  // saved again at once, before anything could watch the new folder: heard as the folder, which stands for its files
  fs.writeFileSync(at('components/chip/component.js'), 'three');
  assert.ok((await hears('components/chip')) || (await hears('components/chip/component.js')));
  await wait(100);
  heard.clear();
  // and later: undo writing the file beside it and renaming it over
  fs.writeFileSync(at('components/chip/component.js.tmp'), 'four');
  fs.renameSync(at('components/chip/component.js.tmp'), at('components/chip/component.js'));
  assert.ok(await hears('components/chip/component.js'), 'a file saved in the replaced folder is heard');
  heard.clear();
  // a folder deleted and made again
  fs.rmSync(at('components/chip'), { recursive: true });
  fs.mkdirSync(at('components/chip'));
  fs.writeFileSync(at('components/chip/component.js'), 'five');
  await wait(100);
  heard.clear();
  fs.writeFileSync(at('components/chip/component.js'), 'six');
  assert.ok(await hears('components/chip/component.js'), 'a file saved in a folder made again is heard');
  stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
