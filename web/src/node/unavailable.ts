// What the browser has no equivalent for (DP9): child processes, servers, a home folder. An operation that needs one
// fails with a message that names the desktop app instead.
const no = (what: string) => () => {
  throw new Error(`${what} is not available in the web version; use the MOGA desktop app or \`npx moga\``);
};
export const spawn = no('running a program');
export const spawnSync = no('running a program');
export const execFileSync = no('running a program');
export const createServer = no('a server');
export const homedir = () => '/home';
export const tmpdir = () => '/tmp';
export const platform = () => 'browser';
export const createInterface = no('reading a process');
export const stripTypeScriptTypes = (s: string) => s;
export default { spawn, spawnSync, execFileSync, createServer, homedir, tmpdir, platform, createInterface, stripTypeScriptTypes };
