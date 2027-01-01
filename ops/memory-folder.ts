// Where the processes of this computer say what they hold: `<MOGA home>/memory`. On Linux that is a link to a folder in
// the computer's memory, so that saying it never waits for the disk (#3272). engine/src/memory/device/folder.rs says why,
// and is the same for the engine: whichever starts first makes it.
import fs from 'node:fs';
import path from 'node:path';
import { home } from './home.ts';

const SHM = '/dev/shm';
export const memoryFolder = () => path.join(home(), 'memory');

const lstat = (at: string) => fs.lstatSync(at, { throwIfNoEntry: false });
const isFolder = (at: string) => fs.statSync(at, { throwIfNoEntry: false })?.isDirectory() ?? false;
const tried = (f: () => void) => {
  try {
    f();
    return true;
  } catch {
    return false;
  }
};

let settled = '';
/** Writes in the folder with `write`. An empty one goes with whoever leaves it or moves it into memory, so one that went
 * between the making and the writing is made again. `alive`: whether a process runs. */
export function inMemoryFolder<T>(alive: (pid: number) => boolean, write: () => T): T {
  for (let left = TIMES; ; left--) {
    make(alive);
    try {
      return write();
    } catch (error) {
      if (!left || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}
/** More than ever start or leave between two steps of one write. */
const TIMES = 8;

/** Makes the folder where it is not there. At a process's first, one on the disk becomes one in memory where nobody is in
 * it. */
function make(alive: (pid: number) => boolean): void {
  const memory = memoryFolder();
  const linux = process.platform === 'linux';
  if (linux && settled !== memory && lstat(memory)?.isDirectory()) empty(memory, alive);
  settled = memory;
  if (isFolder(memory) || (linux && linked(memory))) return;
  fs.mkdirSync(memory, { recursive: true });
}

/** The last to leave takes the folder in memory with it. */
export function leaveMemoryFolder(): void {
  if (process.platform !== 'linux') return;
  tried(() => {
    const at = fs.readlinkSync(memoryFolder());
    tried(() => fs.rmdirSync(path.join(at, 'gpu')));
    fs.rmdirSync(at);
  });
}

function linked(memory: string): boolean {
  const dir = path.dirname(memory);
  fs.mkdirSync(dir, { recursive: true });
  const { uid, dev, ino } = fs.statSync(dir, { bigint: true });
  // anyone may write in it: only a folder of the home's own user is taken
  const made = (at: string) => {
    const fresh = tried(() => fs.mkdirSync(at, { mode: 0o700 }));
    const is = lstat(at);
    const ours = !!is?.isDirectory() && is.uid === Number(uid);
    if (fresh && !ours) tried(() => fs.rmdirSync(at));
    return ours;
  };
  if (lstat(memory)?.isSymbolicLink()) {
    if (made(fs.readlinkSync(memory))) return true;
    fs.rmSync(memory, { force: true });
  }
  const at = path.join(SHM, `moga-${uid}-${dev}-${ino}`);
  // one that started at the same moment made the same link, or an earlier version its folder
  return made(at) && (tried(() => fs.symlinkSync(at, memory)) || isFolder(memory));
}

/** Takes the files of processes that have ended out of a folder on the disk, and the folder where nothing is left. */
function empty(dir: string, alive: (pid: number) => boolean): void {
  tried(() => {
    for (const name of fs.readdirSync(dir)) {
      const pid = Number(/^\d+(?=\.)/.exec(name)?.[0]);
      if (name === 'gpu') empty(path.join(dir, name), alive);
      else if (pid && !alive(pid)) tried(() => fs.rmSync(path.join(dir, name), { force: true }));
    }
    fs.rmdirSync(dir);
  });
}
