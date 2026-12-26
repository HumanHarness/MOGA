// The one `moga serve` of a MOGA home (docs/decisions/shared-serve.md#life): real processes started, killed and left
// (ops/shared-serve.ts, cli/serve.ts), and the rule it leaves by (server/shared-serve.ts).
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { atLeast, parseServe, serveArgs, serves, type ServeInfo } from '../core/serve-info.ts';
import { askServe, takeServe } from '../ops/shared-serve.ts';
import { newProject } from '../ops/projects.ts';
import { sharedServe } from '../server/shared-serve.ts';

const CLI = path.resolve(import.meta.dirname, '../cli/moga.ts');
const HOME = process.env.MOGA_HOME!;
const run = promisify(execFile);
const moga = async (...args: string[]) => (await run(process.execPath, [CLI, ...args], { cwd: os.tmpdir() })).stdout;
const written = () => parseServe(fs.readFileSync(path.join(HOME, 'serve', 'serve.json'), 'utf8'))!;
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
async function until(what: string, done: () => boolean | Promise<boolean>, ms = 20_000) {
  for (const end = Date.now() + ms; !(await done()); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) assert.fail(`not in ${ms} ms: ${what}`);
}
/** A stream held open, as the desktop app holds its own. */
const hold = (url: string) =>
  new Promise<http.ClientRequest>((ok, fail) => {
    const req = http.get(url, { agent: new http.Agent() }, (res) => (res.resume(), ok(req)));
    req.on('error', fail);
  }).then((req) => (req.on('error', () => {}), req));

// a serve stopped by a signal leaves its serve.json on Windows, where process.kill ends it at once: the file may name one
// that ended already
after(() => {
  if (fs.existsSync(path.join(HOME, 'serve', 'serve.json')) && alive(written().pid)) process.kill(written().pid);
});

test('programs that want a serve at once share one, which outlives them and is replaced when it dies', async () => {
  const said = await Promise.all([1, 2, 3].map(() => moga('serve', '--background')));
  const first = written();
  assert.equal(said.filter((s) => s.startsWith('MOGA started')).length, 1);
  for (const s of said) assert.ok(s.includes(`${first.url}/`), s);
  assert.ok(alive(first.pid));
  assert.equal(takeServe(), null);
  // those that found it left its log alone
  const log = fs.readFileSync(path.join(HOME, 'serve', 'serve.log'), 'utf8');
  assert.match(log, /^MOGA → .*\n$/);
  // which another user of this computer may read
  assert.ok(!log.includes(/\/k\/([0-9a-f]{32})$/.exec(first.url)![1]!), log);

  // a second `moga serve` on a project opens it in the one that runs, and ends
  const { dir, id } = newProject('Second');
  assert.ok((await moga('serve', '--project', dir)).includes(`${first.url}/p/${id}/`));
  assert.equal((await askServe('POST', `${first.url}/p/${id}/api/ops/info`, {})).status, 200);

  process.kill(first.pid, 'SIGKILL');
  await until('the killed serve is gone', () => !alive(first.pid));
  await moga('serve', '--background');
  const second = written();
  assert.notEqual(second.pid, first.pid);

  // the app's end is the end of its stream: with nothing else there, the serve goes too, its lock last
  const app = await hold(`${second.url}/api/serve/app`);
  app.destroy();
  await until('the serve leaves with the app', () => !alive(second.pid));
  assert.equal(fs.existsSync(path.join(HOME, 'serve', 'serve.json')), false);
  const free = takeServe();
  assert.ok(free);
  free.release();
});

test('serves started at once, none looked for first: one stays and the others end (the app on Windows)', async () => {
  const all = [1, 2, 3].map(() => spawn(process.execPath, serveArgs(CLI), { cwd: HOME, stdio: 'ignore' }));
  const ended = () => all.filter((c) => c.exitCode !== null);
  await until('two of them end', () => ended().length === 2);
  assert.deepEqual(
    ended().map((c) => c.exitCode),
    [0, 0],
  );
  const stays = all.find((c) => c.exitCode === null)!;
  await until(
    'the third answers',
    async () => fs.existsSync(path.join(HOME, 'serve', 'serve.json')) && (await askServe('GET', `${written().url}/api/serve`)).status === 200,
  );
  assert.equal(written().pid, stays.pid);
  stays.kill();
  await until('it ends', () => stays.exitCode !== null || stays.signalCode !== null);
});

test('the address a dead serve left behind is not asked', async (t) => {
  const asked: string[] = [];
  const other = http.createServer((req, res) => (asked.push(req.url!), res.end()));
  t.after(() => other.close());
  await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
  const gone = spawn(process.execPath, ['-e', '']);
  await new Promise((ok) => gone.on('exit', ok));
  const { port } = other.address() as { port: number };
  const left: ServeInfo = {
    pid: gone.pid!,
    started: new Date().toISOString(),
    url: `http://127.0.0.1:${port}/k/${'0'.repeat(32)}`,
    channel: '',
    version: '99.0.0',
    protocols: [1],
    from: '/',
  };
  fs.mkdirSync(path.join(HOME, 'serve'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'serve', 'serve.json'), JSON.stringify(left));
  assert.match(await moga('serve', '--background'), /^MOGA started/);
  assert.deepEqual(asked, []);
  const { pid } = written();
  process.kill(pid);
  await until('the serve ends', () => !alive(pid));
});

test('a program whose serve cannot start is told why, in one line', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-serve-'));
  // the list of projects cannot be read
  fs.mkdirSync(path.join(home, 'projects.json'));
  const failed = await run(process.execPath, [CLI, 'serve', '--background'], { cwd: os.tmpdir(), env: { ...process.env, MOGA_HOME: home } }).catch((e) => e);
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /^EISDIR.*\n$/);
  fs.rmSync(home, { recursive: true });
});

/** The rule alone, on a server of its own with what is at work set by hand. */
async function serve(leaves: boolean, idle: number) {
  const at = { sessions: 0, jobs: 0, unsent: 0 };
  let why = '';
  let closed = false;
  const info: ServeInfo = {
    pid: process.pid,
    started: new Date().toISOString(),
    url: 'http://127.0.0.1:1',
    channel: '',
    version: '1.2.0',
    protocols: [1],
    from: '/',
  };
  const shared = sharedServe({
    info: () => info,
    leaves,
    uses: { sessions: () => at.sessions, calls: () => 0, borrowers: () => 0, jobs: () => at.jobs, unsent: () => at.unsent },
    handingOver: () => (closed = true),
    pace: { idle, look: 5, gone: 30, beat: 20 },
  });
  const answers: http.ServerResponse[] = [];
  const srv = http.createServer(shared.handler((_req, res) => (res.writeHead(200).flushHeaders(), answers.push(res))));
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  shared.start((w) => (why = w));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  after(() => (srv.close(), srv.closeAllConnections()));
  return { at, url, answers, left: () => why, closed: () => closed };
}
const LONG = 60_000;
const later = () => new Promise((r) => setTimeout(r, 150));

test('it leaves with the app once what the app left at work is done', async () => {
  const s = await serve(true, LONG);
  const app = await hold(`${s.url}/api/serve/app`);
  const events = await hold(`${s.url}/api/events`);
  await later();
  assert.equal(s.left(), '');
  s.at.jobs = 1;
  s.at.unsent = 1;
  // what an app without a window stays for (studio/features/last-window.ts)
  assert.deepEqual(await (await fetch(`${s.url}/api/serve/work`)).json(), { agents: 0, jobs: 1, unsent: 1 });
  app.destroy();
  events.destroy();
  await later();
  assert.equal(s.left(), '');
  s.at.jobs = 0;
  await later();
  assert.equal(s.left(), '', 'a change is still on its way to its room');
  s.at.unsent = 0;
  await until('it leaves', () => !!s.left());
});

test('an app that only listens keeps hearing from it, so its system does not end the stream', async () => {
  const s = await serve(true, LONG);
  let heard = 0;
  const app = http.get(`${s.url}/api/serve/app`, { agent: new http.Agent() }, (res) => res.on('data', () => heard++));
  app.on('error', () => {});
  await until('it has said something three times', () => heard >= 3);
  assert.equal(s.left(), '');
  app.destroy();
});

test('it stays for whoever else uses it when the app goes, and then waits before it leaves', async () => {
  for (const other of ['request', 'session'] as const) {
    const s = await serve(true, LONG);
    const app = await hold(`${s.url}/api/serve/app`);
    const events = other === 'request' ? await hold(`${s.url}/p/p0123456789/api/events`) : null;
    if (!events) s.at.sessions = 1;
    app.destroy();
    await later();
    events?.destroy();
    s.at.sessions = 0;
    await later();
    assert.equal(s.left(), '', other);
  }
});

test('with no app it leaves some time after the last use, and one a person started stays', async () => {
  const [s, person] = await Promise.all([serve(true, 300), serve(false, 1)]);
  s.at.sessions = 1;
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(s.left(), '');
  s.at.sessions = 0;
  await until('it leaves', () => !!s.left());
  const app = await hold(`${person.url}/api/serve/app`);
  app.destroy();
  await later();
  assert.equal(person.left(), '');
});

test('it hands over to a newer MOGA only, after the calls and jobs it has', async () => {
  const s = await serve(false, LONG);
  const ask = (version: string) => askServe('POST', `${s.url}/api/serve/handover`, { version });
  assert.equal((await ask('1.2.0')).status, 409);
  assert.equal((await ask('1.1.9')).status, 409);
  assert.equal(s.closed(), false);
  s.at.jobs = 2;
  await Promise.all([hold(`${s.url}/api/events`), hold(`${s.url}/api/ops/info`)]);
  assert.deepEqual(JSON.parse((await ask('1.10.0')).text), { jobs: 2 });
  assert.equal(s.closed(), true);
  s.at.jobs = 0;
  await later();
  assert.equal(s.left(), '', 'a call is still being answered');
  s.answers.at(-1)!.end();
  s.answers.at(-2)!.end();
  await until('it hands over, whatever only listens', () => !!s.left());
  // whoever still has a connection to it is sent away, to find the next one
  assert.equal((await askServe('GET', `${s.url}/api/serve`)).status, 503);
});

test('a program uses a serve no older than itself that speaks its protocol', () => {
  const info = (version: string, protocols = [1]) => ({ pid: 1, started: '', url: 'http://127.0.0.1:1', channel: '', version, protocols, from: '/' });
  assert.ok(serves(info('0.10.0'), '0.9.9'));
  assert.ok(!serves(info('0.9.9'), '0.10.0'));
  assert.ok(!serves(info('1.0.0', [2]), '0.9.0'));
  assert.ok(atLeast('0.3.0', '0.3.0'));
  // what else may answer at the address, or lie in the file
  for (const text of ['', '{}', 'null', '{"ok":true}', JSON.stringify({ ...info('1.0.0'), url: 'http://example.com:80' })])
    assert.equal(parseServe(text), null, text);
});
