// MOGA in the tab (DP9): the project, the operation context and the registry, the same objects `moga serve` builds,
// over the in-memory file system. Every operation goes through op(), which mirrors what it wrote to OPFS.
import path from 'node:path';
import fs from './node/fs.ts';
import { useComponentHost } from '../../engine/convert-host.ts';
import { Project } from '../../ops/project.ts';
// web/src/engine-draw.ts in the bundle (vite.config.ts tabModules)
import { stageCss } from './engine-draw.ts';
import { EngineRenderer } from '../../ops/engine-draw.ts';
import { acknowledgement, captureEdits, outerRun } from './acknowledge.ts';
import { registry as kernel, UIStream } from '../../ops/registry.ts';
import { idOf, listProjects, onClosed, openProject } from '../../ops/projects.ts';
import type { Context } from '../../ops/context.ts';
import { openChats } from '../../ops/open-chats.ts';
import { backgroundSave, confirmOpening, saveBackground } from './background-save.ts';
// the tab's engine module (agent/engines.ts is swapped for it in the bundle, so this is the same instance)
import { bindEngine } from './engines.ts';
import { boot, ensureProject, flush, HOME, hubSession, keepThrough, loadLibrary, local, mirror, PROJECT, resumeMirror, unloadedProjects } from './store.ts';
import { localCopy } from '../../ops/cloud-sync.ts';
import { HOME_OPS } from './home-ops.ts';
import { ready } from './media.ts';
import { runFlightInWorker } from './flight.ts';
import { written } from './node/fs.ts';
import { formatReady, loadFormat } from './node/format-load.ts';
import { host, resumeLiveSync, roomOf, setLiveSync, syncAccountChanged, writes } from '../../ops/live-sync.ts';
import { setHubUrl } from '../../ops/hub-session.ts';
import { configureWebHub, isUatRuntime } from './hub-config.ts';
import { disableAnalytics } from '../../ops/analytics.ts';
import { registerServiceWorker } from './sw-register.ts';
import { setBaseOf } from './site-base.ts';
import { useIndexStore } from '../../ops/search-index.ts';
import { webIndexStore } from './search-db.ts';

// the tab keeps its projects in sync, hearing every write in its file system (ops/live-sync.ts)
host.on = true;
host.media = 'lazy';
written.add((file) => {
  if (hubSession(file)) syncAccountChanged();
});
writes.watch = (_dir, f) => {
  written.add(f);
  return () => written.delete(f);
};
let ctx: Context | null = null;
const listeners = new Set<() => void>();

// what of each project is only in the tab, in its cloud status (the Studio's 未保存到本机), and the mark of the projects
// browser storage keeps, by name and cloud project, which the page keeps for the next start (local-copy.ts)
localCopy.of = (dir) => local.copy(dir);
const described = (dir: string, name?: string) => {
  const room = roomOf(dir);
  return { name: name ?? nameIn(dir), ...(room ? { room } : {}) };
};
const nameIn = (dir: string) => {
  try {
    return String((JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8') as string) as { name?: string }).name ?? path.basename(dir));
  } catch {
    return path.basename(dir);
  }
};
local.describe = (dir) => described(dir);
local.marks = () =>
  listProjects()
    .filter((p) => !p.missing)
    .map((p) => described(p.dir, p.name));

// search's index, in browser storage and shared by the tabs (search-db.ts): SQLite loads on the first search
const indexes = webIndexStore();
useIndexStore(indexes);
/** The page is being left: search's files are let go for the page after it (search-db.ts). */
export const leave = () => indexes.leave();

/** Starts MOGA in the tab; `step` hears each part begin, for the loading tile's progress line. */
export async function start(
  step: (s: 'worker' | 'project') => void = () => {},
  o: { search?: string; app?: boolean; kept?: string | null } = {},
): Promise<{ fresh: boolean }> {
  step('worker');
  // the phone app's engine is the app's one copy of each project, so it keeps who it is to each room across the system
  // ending it (sync.md#reconnect); a browser tab does not, since the other tabs share its storage
  if (o.app) host.keep = keepThrough;
  // the page registers the service worker; the engine worker (engine-worker.ts) starts after it has
  if (typeof document !== 'undefined') await registerServiceWorker();
  // projects, provider settings and the library index live in the tab's MOGA home, kept with the project
  process.env.MOGA_HOME = HOME;
  // route every Hub operation, sign-in, org call, cloud save and live sync socket to the build's Hub (and refuse prod
  // fallback on UAT). Set via setHubUrl() directly because Vite folds process.env references in browser bundles.
  const hubConfig = {
    configuredHubUrl: import.meta.env.VITE_MOGA_HUB_URL,
    appEnv: import.meta.env.VITE_MOGA_ENV,
    hostname: typeof location === 'object' ? location.hostname : undefined,
  };
  setHubUrl(configureWebHub(hubConfig));
  if (isUatRuntime(hubConfig)) disableAnalytics();
  runFlightInWorker();
  step('project');
  const r = await boot(o.kept);
  // writes that no operation reports (a conversation's turn as it streams) reach browser storage within a second
  setInterval(() => void flush(false), 1000);
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) resumeMirror();
    });
  ctx = contextOf(PROJECT);
  // listed with the others the person makes, so the Studio's project list switches back to it (as `moga serve` does);
  // once only: marked opened on every load, it went to the top of 最近 over the project the person was really in
  if (!listProjects().some((p) => p.id === idOf(PROJECT))) openProject(PROJECT);
  bindEngine({ registry, edit, confirm, ctx: (dir) => (dir ? contextOf(dir) : ctx!) });
  // the start's own writes are made: from now on a write in a tab in memory is a change to lose, and the page keeps
  // the mark of the stored projects (local-copy.ts)
  local.started();
  // ?room=<id> opens another copy's synced project here (docs/decisions/sync.md); the link is only good to its owner
  const room = new URLSearchParams(o.search ?? location.search).get('room');
  if (room) setLiveSync(PROJECT, true, room).catch((err) => console.warn('[moga] live sync', err));
  return r;
}

// a page asks the tab for a project's files where serve.ts serves it: the start project at the root, others at /p/<id>
setBaseOf((dir) => (path.resolve(dir) === path.resolve(PROJECT) ? '' : `/p/${idOf(dir)}`));

// The modules the converter imports from a project's own components (engine/convert-core.ts: the official
// transitions' drawing code, the icon button's sizes and icons), built with the site from MOGA's copies in examples/: the
// tab cannot import a project file by its path. A project's file is answered by the build of the copy it equals, by
// its text; one it changed is not run here (convert-host.ts).
const OFFICIAL = {
  code: import.meta.glob([
    '../../examples/*/components/{wipe-panels,shape-reveal,tile-dissolve,ink-reveal,light-sweep,whip-blur}/{component,cover}.ts',
    '../../examples/*/components/m3e-icon-button/{m3e,icons}.ts',
  ]),
  text: import.meta.glob(
    [
      '../../examples/*/components/{wipe-panels,shape-reveal,tile-dissolve,ink-reveal,light-sweep,whip-blur}/{component,cover}.ts',
      '../../examples/*/components/m3e-icon-button/{m3e,icons}.ts',
    ],
    { query: '?raw', import: 'default' },
  ) as Record<string, () => Promise<string>>,
};
function officialModule(file: string, text: string): Promise<unknown> | null {
  // by its own name: MOGA's <m3e-…> components each carry the same m3e.ts and icons.ts
  const tail = '/' + file.split('/').at(-1);
  const copies = Object.keys(OFFICIAL.text).filter((k) => k.endsWith(tail));
  if (!copies.length) return null;
  return (async () => {
    for (const k of copies) if ((await OFFICIAL.text[k]!()) === text) return OFFICIAL.code[k]!();
    throw new Error(`${file.split('/').slice(-2).join('/')} is not MOGA's own, so it cannot be converted in the browser`);
  })();
}

const contexts = new Map<string, Context>();
/** A project's operation context, made the first time it is asked for: the one the tab starts with, or another
 * the person made or opened (served at /p/<id>/, as `moga serve` serves them). */
export function contextOf(dir: string): Context {
  let c = contexts.get(dir);
  if (!c) {
    const project = new Project(dir);
    c = {
      project,
      renderer: new EngineRenderer(project),
      chats: openChats(project),
      outDir: path.join(dir, 'out'),
      surface: 'http',
      // a project still in JSON is converted to TSX before its first operation, as moga serve converts it
      opened: true,
      // the start screen's operations (home-ops.ts) run before the project is read
      unread: () => unloadedProjects().includes(path.resolve(dir)),
      previewStyles: async () => (await stageCss()).map((s) => s.href),
      convertReady: async () => {
        const [, { host, examples }] = await Promise.all([loadLibrary(), import('virtual:moga-prebuilt')]);
        useComponentHost(host, examples, officialModule);
      },
      htmlDeckStage: () => import('virtual:moga-deck-stage').then((m) => m.default),
      onChange: () => changed(),
    };
    c.chats.beginTurnSave = saveBackground;
    contexts.set(dir, c);
    resumeLiveSync(dir);
  }
  return c;
}

// a project closed (deleted, or taken off the list with close) lets go of its context; the one the tab started with stays
onClosed.add((_id, dir) => dir !== PROJECT && contexts.delete(dir));

function changed() {
  void flush(false);
  listeners.forEach((f) => f());
}
export function onChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export function context(): Context {
  if (!ctx) throw new Error('MOGA has not started');
  return ctx;
}

/** Runs one operation, as the Studio does over HTTP on the desktop. */
export async function op<T>(name: string, input: object = {}): Promise<T> {
  // a changing operation calls ctx.onChange itself, which mirrors the files and tells the Studio
  return (await registry.run(name, input, context())) as T;
}

/** Reads from browser storage the projects an operation works on before it runs: the one it runs in, and any it names
 * (duplicate_project's id, open_project's dir), so it never sees a project with only its moga.json. */
export async function projectsFor(name: string, input: unknown, c?: Context): Promise<void> {
  const waiting = unloadedProjects();
  if (!waiting.length) return;
  const dirs = new Set<string>();
  if (c && !HOME_OPS.has(name)) dirs.add(c.project.dir);
  const named = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(named) : v && typeof v === 'object' ? Object.values(v).flatMap(named) : [];
  for (const v of named(input)) for (const d of waiting) if (v === idOf(d) || (v.startsWith('/') && path.resolve(v) === d)) dirs.add(d);
  // read, then its media's facts read ahead, as a request to it does (serve.ts)
  await Promise.all([...dirs].map((d) => ensureProject(d).then(() => ready(d))));
}
const runOp = kernel.runOp.bind(kernel);
kernel.runOp = async (name: string, input: unknown, c: Context) => {
  await projectsFor(name, input, c);
  // a project deleted while the tab still serves it (the start project's context stays): an operation in it would
  // write its folder again without moga.json, and the tab would fail to start (formal/opfs/OpfsMirror.tla, GuardGone)
  if (!HOME_OPS.has(name) && !fs.existsSync(path.join(c.project.dir, 'moga.json')))
    throw new Error(`the project at ${c.project.dir} was deleted: open another project (list_projects) to work in`);
  // the TSX reader's bytes load before a project's first operation (node/format-load.ts): its compositions are in TSX
  // (each project in JSON is converted when it opens), and every operation on one reads or writes it
  if (!formatReady() && !HOME_OPS.has(name)) await loadFormat();
  return runOp(name, input, c);
};

const edit = captureEdits(mirror.capture);
const confirm = acknowledgement(mirror);
backgroundSave.capture = mirror.capture;
backgroundSave.confirm = confirm;
export const registry = {
  ...kernel,
  run: outerRun(
    kernel.operations,
    // the project is read before the kernel looks whether it is still in JSON (convertOnOpen)
    async (name: string, input: unknown, c: Context) => {
      await projectsFor(name, input, c);
      return kernel.run(name, input, c);
    },
    async (result, changes) => {
      if (!(result instanceof UIStream)) return confirm(result, changes);
      if (!changes.size) return result;
      return new UIStream(confirmOpening(result.stream, confirm(undefined, changes)));
    },
    edit,
  ),
};
