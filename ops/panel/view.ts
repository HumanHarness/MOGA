// A view an extension draws itself, open in the Studio (docs/decisions/tool-panels.md, "Views"). Its code runs in the
// Studio's own process, in a QuickJS of its own (studio/ext/moga-native/src/extension.rs), and reaches MOGA only through
// here: the host holds the lease and runs what the code asks for with it, as it does for a panel (host.ts).
//
// A saved version is handed out as a trial beside the one that shows. It is installed, and may ask for anything, only
// once the Studio says it drew itself, so code that does not start changes nothing.
import crypto from 'node:crypto';
import { errorCode } from '../../core/error-code.ts';
import { MANIFEST_FILE, readManifest, type ExtensionManifest } from '../../core/extension-manifest.ts';
import type { PanelNotice } from '../../core/panel-rpc.ts';
import type { ViewLoad, ViewReply, ViewShown } from '../../core/view-rpc.ts';
import type { Context } from '../context.ts';
import { holds, openLease } from '../extension-access.ts';
import type { Lease } from '../extension-lease.ts';
import { dataDir, filesHash, installedFiles, installExtension, projectKey, readFolder, standing } from '../extensions.ts';
import { runAsExtension } from '../operation.ts';
import { buildView } from './build.ts';
import { answer, type Asked } from './fetch.ts';
import { followFolder, onPanelChanged } from './live.ts';

/** The most one view's code may keep in memory, and how long one call into it may take. */
/** What @moga/extension's `fetch` asks for: no operation, so no extension names it among them. */
const FETCH = 'fetch';
const MEMORY_MB = 128;
const CALL_MS = 100;

const open = new Map<string, View>();
export function findView(session: string, ctx: Context): View | undefined {
  const v = open.get(session);
  return v?.dir === ctx.project.dir ? v : undefined;
}
export function viewOf(session: string, ctx: Context): View {
  const v = findView(session, ctx);
  if (!v) throw new Error('This view is closed. Open it again.');
  return v;
}

export async function openView(ctx: Context, extension: string, view: string): Promise<ViewShown> {
  // one of each in a project: a window that reopens it takes over
  for (const v of open.values()) if (v.dir === ctx.project.dir && v.extension === extension && v.view === view) v.close();
  const v = new View(ctx.project.dir, extension, view);
  open.set(v.session, v);
  try {
    await v.start();
  } catch (e) {
    v.close();
    throw e;
  }
  return v.shown();
}

/** Every Studio on the project is gone. */
export function closeViews(dir: string) {
  for (const v of open.values()) if (v.dir === dir) v.close();
}

type Trial = { hash: string; title: string; version: string; load: ViewLoad };

class View {
  readonly session = crypto.randomUUID();
  readonly dir: string;
  readonly extension: string;
  readonly view: string;
  readonly #project: string;
  #lease!: Lease;
  #n = 0;
  /** The version that shows, and the one on its way. */
  #runs: Trial | null = null;
  #next: Trial | null = null;
  #notice: PanelNotice | null = null;
  #stopped = false;
  #seq = 0;
  #turn: Promise<unknown> = Promise.resolve();
  #unfollow = () => {};

  constructor(dir: string, extension: string, view: string) {
    this.dir = dir;
    this.extension = extension;
    this.view = view;
    this.#project = projectKey(dir);
  }

  shown(): ViewShown {
    const at = this.#next ?? this.#runs;
    return {
      session: this.session,
      extension: this.extension,
      view: this.view,
      title: at?.title ?? this.view,
      version: at?.version ?? '',
      seq: this.#seq,
      state: this.#stopped ? 'stopped' : 'on',
      load: at?.load ?? null,
      notice: this.#notice,
    };
  }
  #tell(notice: PanelNotice | null) {
    this.#notice = notice;
    this.#seq++;
    if (open.has(this.session)) for (const f of onPanelChanged) f(this.dir, { view: this.shown() });
  }
  #inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.#turn.then(run);
    this.#turn = mine.catch(() => {});
    return mine;
  }

  start = () =>
    this.#inTurn(async () => {
      this.#hold(openLease(this.extension, this.dir));
      this.#next = await this.#installed();
      const s = standing(this.extension, this.#project);
      this.#notice = s?.runs === s?.latest ? null : { code: 'waiting' };
      this.#unfollow = followFolder(s?.installed.source, (source) => void this.#inTurn(() => this.#saved(source)));
    });

  #hold(lease: Lease) {
    this.#lease = lease;
    // a view has no parameters the person binds: its edits may reach any element of the project's compositions
    lease.reach = 'compositions';
    lease.signal.addEventListener('abort', () => void this.#inTurn(() => this.#ended(lease)), { once: true });
  }
  async #made(files: Map<string, Buffer>, hash: string, manifest: ExtensionManifest): Promise<Trial> {
    const entry = manifest.contributes.views.find((v) => v.id === this.view);
    if (manifest.id !== this.extension || !entry) throw new Error(`${this.extension} has no view "${this.view}"`);
    const code = await buildView(files, entry.entry);
    const load: ViewLoad = {
      n: ++this.#n,
      app: 'app.moga.extension.' + this.extension.replace(/^@/, '').replace('/', '.'),
      code,
      capabilities: { host: ['moga'] },
      dataDir: dataDir(this.extension),
      memoryMb: MEMORY_MB,
      callMs: CALL_MS,
    };
    return { hash, title: entry.title, version: manifest.version, load };
  }
  /** The version the person's grant covers. */
  #installed() {
    const { hash } = this.#lease;
    const version = standing(this.extension, this.#project)?.runs;
    if (version?.hash !== hash) throw new Error('The extension changed. Open it again.');
    return this.#made(installedFiles(hash), hash, version.manifest);
  }

  /** Its access ended: a grant or an installed version that still covers it goes on; anything else stops it. */
  async #ended(lease: Lease) {
    if (lease !== this.#lease || this.#stopped) return;
    try {
      this.#hold(openLease(this.extension, this.dir));
      if (this.#lease.hash !== (this.#next ?? this.#runs)?.hash) this.#next = await this.#installed();
      this.#tell(null);
    } catch (e) {
      this.#stop(errorCode(e) ? { code: 'stopped' } : { code: 'failed', detail: (e as Error).message.slice(0, 300) });
    }
  }
  #stop(notice: PanelNotice) {
    this.#stopped = true;
    this.#runs = this.#next = null;
    this.#unfollow();
    this.#lease?.end();
    this.#tell(notice);
  }
  close() {
    open.delete(this.session);
    if (!this.#stopped) this.#stop({ code: 'stopped' });
  }

  /** A saved file: built here, then tried by the Studio beside the version that shows. */
  async #saved(source: string) {
    if (this.#stopped) return;
    try {
      const files = readFolder(source);
      const hash = filesHash(files);
      if (hash === this.#next?.hash) return;
      if (hash === this.#runs?.hash) {
        // back to what runs: what was said of the file in between is over
        this.#next = null;
        return this.#tell(null);
      }
      this.#next = await this.#made(files, hash, readManifest(files.get(MANIFEST_FILE)?.toString('utf8') ?? ''));
      this.#tell(null);
    } catch (e) {
      this.#next = null;
      this.#tell({ code: 'broken', detail: (e as Error).message.slice(0, 300) });
    }
  }

  /** What the Studio says of a version it was handed. */
  event(n: number, kind: 'ready' | 'failed', detail?: string): Promise<ViewReply> {
    return this.#inTurn(async () => {
      const next = this.#next;
      const reply = (show: boolean) => (this.#seq++, { shown: this.shown(), show });
      if (this.#stopped || next?.load.n !== n) return reply(false);
      if (kind === 'failed') {
        this.#next = null;
        this.#notice = { code: this.#runs ? 'broken' : 'failed', ...(detail ? { detail: detail.slice(0, 300) } : {}) };
        return reply(false);
      }
      if (next.hash !== this.#lease.hash) {
        const s = standing(this.extension, this.#project);
        try {
          if (!s || filesHash(readFolder(s.installed.source)) !== next.hash) return reply(false); // saved again meanwhile: that one is on its way
          installExtension(s.installed.source, this.dir);
          const lease = openLease(this.extension, this.dir);
          if (lease.hash !== next.hash) {
            // it asks for something else than the person accepted: the version they accepted goes on
            lease.end();
            this.#next = null;
            this.#notice = { code: 'waiting' };
            return reply(false);
          }
          this.#hold(lease);
        } catch (e) {
          this.#next = null;
          this.#notice = { code: 'broken', detail: (e as Error).message.slice(0, 300) };
          return reply(false);
        }
      }
      this.#runs = next;
      this.#next = null;
      if (this.#notice?.code !== 'waiting') this.#notice = null;
      return reply(true);
    });
  }

  /** What the code that shows asks for, under the lease: refused by it, or done. */
  async call(ctx: Context, n: number, operation: string, input: unknown): Promise<{ value: unknown }> {
    await this.#turn;
    if (this.#stopped || this.#runs?.load.n !== n) throw new Error('This version of the view no longer runs.');
    const lease = this.#lease;
    if (operation !== FETCH) return { value: await runAsExtension(lease, operation, input ?? {}, ctx) };
    holds(lease);
    const value = await answer(lease.hosts, (input ?? {}) as Asked, ctx.signal ? AbortSignal.any([ctx.signal, lease.signal]) : lease.signal);
    holds(lease);
    return { value };
  }
}
