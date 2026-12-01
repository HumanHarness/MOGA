// MOGA in the tab (DP9): the project, the operation context and the registry, the same objects `moga serve` builds,
// over the in-memory file system. Every operation goes through op(), which mirrors what it wrote to OPFS.
import path from 'node:path';
import { Project, REPO } from '../../ops/project.ts';
import { Renderer } from '../../ops/render.ts';
import { Chats } from '../../agent/chat.ts';
import { registry } from '../../ops/registry.ts';
import type { Context } from '../../ops/context.ts';
// the tab's engine module (agent/engines.ts is swapped for it in the bundle, so this is the same instance)
import { bindEngine } from './engines.ts';
import { boot, flush, HOME, PROJECT } from './store.ts';

let ctx: Context | null = null;
const listeners = new Set<() => void>();

export async function start(): Promise<{ fresh: boolean }> {
  if ('serviceWorker' in navigator) {
    await navigator.serviceWorker.register(import.meta.env.DEV ? '/src/sw.ts' : '/sw.js', { type: 'module', scope: '/' });
    await navigator.serviceWorker.ready;
  }
  // projects, provider settings and the library index live in the tab's MOGA home, kept with the project
  process.env.MOGA_HOME = HOME;
  const r = await boot();
  // writes that no operation reports (a conversation's turn as it streams) reach browser storage within a second
  setInterval(() => void flush(), 1000);
  const project = new Project(PROJECT);
  ctx = {
    project,
    renderer: new Renderer(project),
    chats: new Chats(project, REPO),
    outDir: path.join(PROJECT, 'out'),
    surface: 'http',
    onChange: () => changed(),
  };
  bindEngine({ registry, ctx: () => ctx! });
  return r;
}

function changed() {
  void flush();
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

export { registry };
