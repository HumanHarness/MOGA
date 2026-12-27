// Run the store alone in a blank tab so only the test advances the mirror.
import type { MirrorTab } from './mirror-api.ts';
import fs, { touched, vol } from '../src/node/fs.ts';
import { boot, ensureProject, flush, PROJECT } from '../src/store.ts';
import { deletedWaiting, makeFiles } from './made-exercise.ts';
import { askedMidway, heardMidway, makeShared, openShared, shareFiles, sharedNow, tellShared } from './shared-exercise.ts';
import { deletionTest, exercise, heldInTheWay, madeAgain, reopen } from './mirror-exercise.ts';
import { remember } from '../src/tabs.ts';
import { exclusiveDir } from '../../ops/history.ts';

async function mirrorTest() {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga', { create: true });
  const dir = await root.getDirectoryHandle('project', { create: true });
  async function store(name: string, text: string) {
    const handle = await dir.getFileHandle(name, { create: true });
    const writer = await handle.createWritable();
    await writer.write(text);
    await writer.close();
    return handle;
  }
  await store('moga.json', '{}');
  const file = await store('heard.txt', '');
  await store('loading.txt', 'older');
  await boot();
  const heard = PROJECT + '/heard.txt';
  const loading = PROJECT + '/loading.txt';
  const bytes = File.prototype.arrayBuffer;
  File.prototype.arrayBuffer = async function () {
    const data = await bytes.call(this);
    if (this.name === 'loading.txt') fs.writeFileSync(loading, 'during load');
    return data;
  };
  await ensureProject(PROJECT);
  File.prototype.arrayBuffer = bytes;
  const dirty = touched.has(heard);
  const loaded = fs.readFileSync(loading, 'utf8');

  // Also exercise a genuinely queued path. Deliver the other tab's already-read
  // update between the mirror's memory snapshot and completion of its OPFS read.
  await store('heard.txt', 'from a');
  fs.writeFileSync(heard, '');
  const text = File.prototype.text;
  let deliver = (value: string) => {
    vol.writeFileSync(heard, value);
    remember(heard, new TextEncoder().encode(value));
  };
  File.prototype.text = async function () {
    const value = await text.call(this);
    if (this.name === 'heard.txt') deliver(value);
    return value;
  };
  await flush();
  const stored = await text.call(await file.getFile());
  const memory = fs.readFileSync(heard, 'utf8');

  fs.writeFileSync(heard, 'first');
  deliver = () => fs.writeFileSync(heard, 'local');
  await flush();
  File.prototype.text = text;
  const pending = touched.has(heard);
  await flush();
  const edited = await (await file.getFile()).text();

  fs.writeFileSync(heard, 'before close');
  const close = FileSystemWritableFileStream.prototype.close;
  FileSystemWritableFileStream.prototype.close = async function () {
    await close.call(this);
    fs.writeFileSync(heard, 'during close');
  };
  await flush();
  FileSystemWritableFileStream.prototype.close = close;
  await flush();
  const late = await (await file.getFile()).text();

  // An operation has read the old body and will write its edit after an await.
  // A merge completing inside that await must wait for the operation's lock.
  await store('heard.txt', 'other tab');
  const inside = await exclusiveDir(PROJECT, async () => {
    fs.writeFileSync(heard, late);
    await flush();
    const seen = fs.readFileSync(heard, 'utf8');
    fs.writeFileSync(heard, 'last edit');
    return seen;
  });
  await flush();
  return { dirty, heard: memory, stored, pending, edited, loaded, late, inside, last: await (await file.getFile()).text() };
}

const tab: MirrorTab = {
  deletedWaiting,
  askedMidway,
  deletionTest,
  exercise,
  heardMidway,
  heldInTheWay,
  madeAgain,
  makeFiles,
  makeShared,
  openShared,
  reopen,
  shareFiles,
  sharedNow,
  tellShared,
};
Object.assign(globalThis, { mirrorTest, ...tab });
