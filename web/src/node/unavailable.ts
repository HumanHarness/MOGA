// What the browser has no equivalent for (DP9): child processes, servers, a home folder. An operation that needs one
// fails with a message that names the desktop app instead.
import { ffprobe } from '../media.ts';

const no = (what: string) => () => {
  throw new Error(`${what} is not available in the web version; use the MOGA desktop app or \`npx moga-studio\``);
};
export const spawn = no('running a program');
export const fork = no('running a program');
// ffprobe answers from what the tab read ahead (media.ts); no other program runs
const run = no('running a program');
export const spawnSync = (cmd: string, args: string[] = []) => (cmd === 'ffprobe' ? ffprobe(args) : run());
export const execFileSync = no('running a program');
// the callback form answers with the error, as Node does for a program that is not there (ops/fonts.ts then lists none)
export const execFile = (cmd: string, ...rest: unknown[]) => {
  const done = rest.findLast((a) => typeof a === 'function') as ((e: Error, out: string, err: string) => void) | undefined;
  const e = Object.assign(new Error(`running ${cmd} is not available in the web version`), { code: 'ENOENT' });
  queueMicrotask(() => done?.(e, '', ''));
};
export const createServer = no('a server');
// the tab's home folder is kept with the project in browser storage (store.ts mirrors /moga), so the MOGA home is too
export const homedir = () => '/moga/home';
export const tmpdir = () => '/tmp';
export const platform = () => 'browser';
// what the browser says it has (Chrome: navigator.deviceMemory, in GiB, at most 8); elsewhere a guess (ops/memory.ts)
export const totalmem = () => ((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory ?? 4) * 2 ** 30;
export const createInterface = no('reading a process');
export const stripTypeScriptTypes = (s: string) => s;
// a require that loads nothing: what reaches for a Node module (esbuild) fails when it is called
export const createRequire = () => no('loading a Node module');
export default {
  spawn,
  fork,
  spawnSync,
  execFileSync,
  execFile,
  createServer,
  homedir,
  tmpdir,
  platform,
  totalmem,
  createInterface,
  stripTypeScriptTypes,
  createRequire,
};
