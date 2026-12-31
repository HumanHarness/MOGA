// MOGA CLI, generated from the operation registry: `moga <operation> [args] [--flag value]`.
// Extra command: `moga serve` (Studio + HTTP API). `moga mcp` is mcp/forward.ts's (cli/moga.ts).
import { autoSync, keepSynced, PROJECT_WRITES, projectStamp, syncNow } from '../ops/cloud-sync.ts';
import { ANY_PROJECT, clipsSettled, registry, OPS } from '../ops/registry.ts';
import { findProject } from '../ops/project.ts';
import type { Context } from '../ops/context.ts';
import { createContext } from '../ops/context.ts';
import { asks, host as liveHost, isLive, keepLive } from '../ops/live-sync.ts';
import { keepWatching, watchProject } from '../ops/project-watch.ts';
import { runAsk } from '../agent/ask-turn.ts';
import { keepNative } from '../ops/live-owner.ts';
import { openDoor } from '../mcp/door.ts';
import { createHandler, listen, servedProjects, withProjects } from '../server/http.ts';
import { keepSwept, noteCaches } from '../ops/cache-sweep.ts';
import { readArgs } from './args.ts';
import { sayWaiting, serveInBackground } from './background.ts';
import { shareServe, useServe } from './serve.ts';
import { keyed, serveKey } from '../server/serve-key.ts';
import { withoutKey } from '../core/serve-info.ts';
import { MOGA_VERSION } from '../core/extension-manifest.ts';
import { findServe, keepLog, takeOrFind, type Held } from '../ops/shared-serve.ts';
import { servedAt } from '../ops/studio-page.ts';
import { idOf, listProjects, newProject, openProject } from '../ops/projects.ts';
import fs from 'node:fs';
import http, { type RequestListener } from 'node:http';
import path from 'node:path';
import type { Lint } from '../core/chat-rpc.ts';
import { setSource, type LoggedError } from '../core/log.ts';
import { keepLogOnDisk } from '../ops/log-store.ts';
import { nodeCheck } from '../ops/registry/setup.ts';
import { convertOnOpen, formatFirst } from '../ops/registry/convert-project.ts';
import { installedEngine, useEngine } from '../ops/engine-package.ts';
import { startAnalytics } from '../ops/analytics.ts';

type Schema = { type?: string | string[]; items?: Schema; enum?: string[]; description?: string };

const { flags, words: pos } = readArgs(process.argv.slice(2));
const cmd = (pos.shift() || 'help').replace(/-/g, '_');
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function coerce(v: unknown, schema: Schema = {}): unknown {
  if (typeof v !== 'string') return v;
  // a JSON array as is (lists of objects), otherwise a comma-separated list
  if (schema.type === 'array' && v.trim().startsWith('[')) return JSON.parse(v);
  if (schema.type === 'array') return v.split(',').map((x): unknown => coerce(x, schema.items));
  if (schema.type === 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

/** The commands that are no operation, as `help` tells them. */
const COMMANDS: Record<string, string> = {
  serve: `moga serve

Studio + HTTP API (POST /api/ops/<name>). Outside a project it starts on the project opened last. One serve runs for a
MOGA home: when one is there already, it is used.

  --project    string   the project it starts on
  --port       number   default 8790, or a free one when that is taken
  --background          start it on its own and return once it answers
  --leave-when-idle     end it when nobody has used it for a while`,
  mcp: `moga mcp

MCP server over stdio, one tool per operation. It passes the messages on to the one moga serve, and starts it if needed.

  --project    string   the project it works on`,
};

async function help(name?: string) {
  // what an agent working from a terminal reads first: the same guide an MCP client gets as the server's instructions
  if (name === 'guide') return console.log((await import('../mcp/server.ts')).guide());
  if (name && Object.hasOwn(COMMANDS, name)) return console.log(COMMANDS[name]);
  if (name && OPS[name]) {
    const o = OPS[name];
    console.log(`moga ${name.replace(/_/g, '-')} ${(o.positional || []).map((p) => `<${p}>`).join(' ')}\n\n${o.description}\n`);
    for (const [k, s] of Object.entries(o.input.properties as Record<string, Schema>))
      console.log(
        `  --${k.padEnd(12)} ${(s.type || (s.enum ? s.enum.join('|') : 'json')).toString().padEnd(8)} ${(o.input.required || []).includes(k) ? 'required ' : ''}${s.description || ''}`,
      );
    return;
  }
  console.log('moga <operation> [args] [--flag value] [--input <json>] [--project <dir>] [--json]\n');
  for (const o of registry.operations) console.log(`  ${o.name.replace(/_/g, '-').padEnd(18)} ${o.description.split('. ')[0]}`);
  console.log(
    `  ${'serve'.padEnd(18)} Studio + HTTP API (POST /api/ops/<name>)\n  ${'mcp'.padEnd(18)} MCP server over stdio, one tool per operation\n\nmoga help <operation> for its flags; moga help guide for how to make a film in few steps.`,
  );
}

function printLint(r: Lint, composition: unknown) {
  if (!r.issues.length) return console.log(`✓ ${composition}: no lint issues`);
  for (const i of r.issues) console.log(`${i.severity.padEnd(6)} ${i.rule.padEnd(22)} ${i.element ?? ''}  ${i.message}\n      fix: ${i.fix}`);
}

type Doctor = {
  ok: boolean;
  summary: string;
  checks: { id: string; ok: boolean; detail: string; need: string; fix?: string }[];
};
function printDoctor(r: Doctor) {
  for (const c of r.checks) {
    console.log(`${c.ok ? '✓' : '✗'} ${c.id.padEnd(9)} ${c.detail}`);
    if (!c.ok) console.log(`  ${''.padEnd(9)} ${c.need}\n  ${''.padEnd(9)} fix: ${c.fix}`);
  }
  console.log(`\n${r.summary}`);
}

/** Where `moga serve` starts when it is not run in a project: the project opened last, else a new empty one named in
 * the language of this computer (LANG); the start screen offers the sample from the Marketplace. */
function serveStart(): string {
  const last = listProjects().find((p) => !p.missing);
  if (last) return last.dir;
  const lang = (process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || 'en').replace('_', '-');
  const name = lang.startsWith('zh') ? '我的工程' : 'My project';
  return newProject(name).dir;
}

function writesProject(dir: string, name: string, input: Record<string, unknown>) {
  if (!PROJECT_WRITES.has(name)) return false;
  if (name === 'rename_project') return input.id === idOf(dir);
  if (name === 'project_settings') return input.name !== undefined || input.about !== undefined;
  if (name === 'ci') return !!input.update;
  if (name === 'fetch_media') return !input.list;
  if (name === 'inbox') return !input.peek;
  return true;
}

// behind a proxy (HTTPS_PROXY, as on a company network or in an agent's sandbox) Node's fetch and WebSocket go direct
// unless told; live sync's room is a WebSocket, so it would stay offline there
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY)
  (http as { setGlobalProxyFromEnv?: () => void }).setGlobalProxyFromEnv?.();

(async () => {
  if (cmd === 'help') return help(pos[0] && pos[0].replace(/-/g, '_'));
  // before anything is opened: asking how a command works never runs it
  if (flags.help) return help(cmd);
  // every MOGA process on the computer keeps its steps in the same daily log (logs, export_logs)
  setSource(cmd === 'serve' ? 'server' : 'cli');
  keepLogOnDisk();
  startAnalytics();
  // the desktop app's own MOGA (studio/features/engine.ts): its ffmpeg and ffprobe sit beside it in bin/, and what is
  // missing downloads on first use. It is known by where it lies, <engine>/moga/dist beside
  // <engine>/bin, and not told: an agent's `moga mcp` starts it too, and the app then uses the serve that made
  const exe = process.platform === 'win32' ? '.exe' : '';
  const bin = path.resolve(import.meta.dirname, '..', '..', 'bin');
  if (path.basename(import.meta.dirname) === 'dist' && fs.existsSync(path.join(bin, `ffmpeg${exe}`))) {
    process.env.MOGA_DESKTOP = '1';
    process.env.PATH = [bin, process.env.PATH].join(path.delimiter);
    // its engine (scripts/engine-build.ts), with the CEF the app carries beside bin/ (ops/cef.ts downloads one only if it
    // is missing)
    useEngine(bin);
    const cef = path.join(bin, '..', 'cef');
    if (!process.env.MOGA_CEF_PATH && fs.existsSync(path.join(cef, '.complete'))) process.env.MOGA_CEF_PATH = path.resolve(cef);
  } else if (path.basename(import.meta.dirname) === 'dist') {
    // installed with npm: the engine is this platform's own package beside MOGA's
    const engine = installedEngine(import.meta.url);
    if (engine) useEngine(engine);
    process.env.MOGA_NPM = '1';
  }
  const project = typeof flags.project === 'string' ? flags.project : undefined;
  // one `moga serve` for a MOGA home (ops/shared-serve.ts): one that runs already is used, and an older one makes way
  let held: Held | undefined;
  if (cmd === 'serve') {
    if (flags.background) return serveInBackground();
    const got = await takeOrFind(MOGA_VERSION, sayWaiting());
    if ('there' in got) return useServe(got.there, project ?? findProject() ?? undefined);
    held = got.held;
    if (flags['leave-when-idle']) keepLog();
  }
  // the project operations (new_project, list_projects, ...) run anywhere; every other one needs a project
  const placed = !!project || !!findProject();
  // a serve that an agent or the app started where there is no project yet makes one when a Studio asks for it
  const none = cmd === 'serve' && !!flags['leave-when-idle'] && !placed && !listProjects().some((p) => !p.missing);
  const free = none || (ANY_PROJECT.has(cmd) && !placed);
  // `moga serve` outside a project (npx -y moga-studio serve, for the desktop app) starts on the project opened last, or on
  // a copy of the sample the first time
  const start = cmd === 'serve' && !placed && !none ? serveStart() : project;
  const ctx = free ? ({ surface: 'cli' } as Context) : { ...createContext(start, { opened: cmd === 'serve' }), surface: 'cli' as const };
  if (ctx.project) noteCaches(ctx.project.dir);
  if (cmd === 'serve') {
    // a project still in JSON opens in TSX: converted before the Studio reads it
    const main = none ? null : ctx;
    if (main)
      await convertOnOpen(
        main,
        (n, i, c) => registry.runOp(n, i, c),
        (m) => console.error(`MOGA: ${main.project.name} ${m}`),
      );
    // an older Node serves, but its Studio can miss changes to the files (ops/registry/setup.ts nodeCheck): said first
    const node = nodeCheck();
    if (!node.ok) console.error(`MOGA: ${node.detail} is older than it needs (${node.need}); the Studio may not redraw every change. ${node.fix}`);
    // every other project the person works on is served too, at /p/<id>/ (list_projects), each with its own renderer;
    // one closed (deleted, or taken off the list with close) is served no more
    const { serveProjectMcp } = await import('../mcp/http.ts');
    const handlerFor = (c: Context) => createHandler(c.project, { registry, ctx: c, mcp: (req, res) => serveProjectMcp(c, req, res) });
    const served = servedProjects((dir) => {
      const c = { ...createContext(dir, { opened: true }), surface: 'cli' as const };
      noteCaches(dir);
      return { handler: handlerFor(c), ctx: c };
    });
    let made: RequestListener | undefined;
    const handler = withProjects(main ? handlerFor(main) : (req, res) => (made ??= served.of(idOf(serveStart())))(req, res), served.of);
    const opened = () => [...(main ? [main.project.dir] : []), ...served.dirs()].filter((d) => fs.existsSync(path.join(d, 'moga.json')));
    const contextOf = (dir: string): Context => (main && path.resolve(dir) === main.project.dir ? main : served.contextOf(dir));
    const door = await openDoor(contextOf);
    const shared = shareServe(held!, door, opened, !!flags['leave-when-idle']);
    const key = serveKey();
    const answer = keyed(key, shared.handler(handler));
    const srv = await listen(answer, +(flags.port || 8790)).catch((e: NodeJS.ErrnoException) => {
      if (!flags.port && e.code === 'EADDRINUSE') return listen(answer, 0);
      throw e;
    });
    const port = (srv.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/k/${key}`;
    if (main) openProject(main.project.dir);
    // live sync: the app is the one copy of each synced project on this computer; it hears every process's edits, and
    // runs the messages other devices send to the chats started here (their Claude Code or Codex session is here)
    // the ask's id is the person's message's: a conversation that answered it already runs no turn for it again; queued
    // behind a turn running in the chat, it is done once its own turn ended (agent/ask-turn.ts runAsk)
    asks.run = (dir, chat, input, id) =>
      runAsk(
        dir,
        (i) => registry.run('chat_send', { ...i, chat }, contextOf(dir)),
        () => contextOf(dir).chats.get(chat),
        input,
        id,
        (message) => contextOf(dir).chats.held.moving(chat, message),
      );
    asks.stop = (dir, chat) => void contextOf(dir).chats.stop(chat);
    // this computer's one copy of each project keeps who it is to its room across a restart (sync.md#reconnect)
    liveHost.keep = keepNative;
    // what a program outside MOGA writes in any of them is found and recorded, with or without a Studio or a room
    liveHost.watch = watchProject;
    keepWatching(opened);
    keepLive(opened);
    // auto sync: this project and every other one opened here, unless it is live
    keepSynced(() => opened().filter((d) => !isLive(d)));
    // every project's caches keep to one total on their disk
    keepSwept();
    shared.up(srv, base);
    servedAt(`${base}/`);
    // one that keeps what it prints in a file (keepLog) writes no key there: serve.json, which only its user can read, has it
    console.log(`MOGA → ${flags['leave-when-idle'] ? withoutKey(base) : base}/${main ? `  (${main.project.dir})` : ''}`);
    return;
  }
  const op = OPS[cmd];
  if (!op) {
    help();
    process.exitCode = 2;
    return;
  }
  // the page a person can open, when one is served now
  if (cmd === 'link')
    await findServe(null).then(
      (s) => s && servedAt(`${s.url}/`),
      () => {},
    );
  const input: Record<string, unknown> = typeof flags.input === 'string' ? JSON.parse(flags.input) : {};
  const props = op.input.properties as Record<string, Schema>;
  (op.positional || []).forEach((k, j) => pos[j] !== undefined && (input[k] = coerce(pos[j], props[k])));
  for (const [k, v] of Object.entries(flags)) if (!['input', 'project', 'json'].includes(k)) input[camel(k)] = coerce(v, props[camel(k)]);
  // a slow step (a download) draws one line that updates in place, on a terminal only
  let drawn = false;
  if (process.stderr.isTTY)
    ctx.progress = ({ done, total, message }) => {
      const pct = total ? ` ${Math.min(100, Math.floor((done / total) * 100))}%` : '';
      process.stderr.write(`\r\x1b[2K${message}${pct}`);
      drawn = true;
    };
  const stop = () => {
    if (drawn) process.stderr.write('\r\x1b[2K');
    drawn = false;
  };
  try {
    // drawn by today's rules: an older project is moved first, as opening it in the Studio does
    if (!free && cmd !== 'convert_project' && cmd !== 'cloud_pull')
      await formatFirst(
        ctx,
        (n, i, c) => registry.runOp(n, i, c),
        (m) => console.error(`MOGA: ${ctx.project.name} ${m}`),
      );
    const auto = !free && cmd !== 'cloud_pull' && (op.mutates || (op.writes && writesProject(ctx.project.dir, cmd, input))) && autoSync();
    const before = auto && !op.mutates ? projectStamp(ctx.project.dir) : undefined;
    const r = (await registry.run(cmd, input, ctx).finally(stop)) as Lint & { verdict?: string; ok?: boolean };
    if (cmd === 'lint' && !flags.json) printLint(r, input.composition);
    else if (cmd === 'doctor' && !flags.json) printDoctor(r as unknown as Doctor);
    else console.log(JSON.stringify(r, null, 2));
    if ((cmd === 'lint' && r.errors) || (cmd === 'ci' && r.verdict === 'fail') || (cmd === 'doctor' && !r.ok)) process.exitCode = 1;
    // hub_import can edit this project or open a whole project beside it. A cloud pull already synced.
    if (auto && !process.exitCode && autoSync() && fs.existsSync(path.join(ctx.project.dir, 'moga.json'))) {
      await clipsSettled();
      const edited = op.mutates && !(cmd === 'clean' && input.dry_run) && !(cmd === 'hub_import' && 'opened' in r && r.opened);
      const after = before !== undefined ? projectStamp(ctx.project.dir) : undefined;
      if (edited || (after !== undefined && before !== after)) await syncNow(ctx.project.dir);
    }
  } catch (e) {
    const ref = (e as LoggedError).ref;
    console.error('error: ' + (e as Error).message + (ref ? ` (${ref}: moga logs ${ref})` : ''));
    process.exitCode = 2;
  } finally {
    await clipsSettled(); // a mark's clip renders after it is saved: let it land before the browser closes
    await ctx.renderer?.close();
  }
})();
