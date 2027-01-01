// The desktop's page server (docs/decisions/gpu-engine.md, "Html pages in the Studio"): the `<Html>` pages the
// engine's Wasm build cannot draw itself, drawn by `moga-gpu --pages` (CEF, off screen) in a process of its own, one
// per project, started the first time a preview asks and released after the last request goes quiet. The engine says which
// pages a frame wanted (`pages` in a draw's answer, engine/src/outside/handed.rs); the preview posts them to
// /api/pages and hands the frames back to the engine (`outside`). Nothing here knows how a page is drawn. What a page
// draws in a place is asked of a second process of the same kind (`projectPages`).
//   POST /api/pages  { pages: [Wanted…], budget: ms } → the page server's answer: [u32 LE n][n bytes JSON][u32 LE m][m bytes RGBA]
//   JSON: { pages: [{ key, frame, width, height, offset, len }…], errors: [{ key, error }…] } or { error }
//   With `gone: [ms…]` (a film that plays: several frames of each page, engine/src/bin/moga-gpu.rs) one such message for
//   each frame, as soon as it is drawn, until one with `last: true`. A client that leaves before ends the ask.
//   With `parts: [x, y, w, h]`: what the one page named draws there, in plain JSON: { parts: […] }, { error } or { waiting }.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cefArchive, cefEnv, cefFound, cefState, downloadsCef, ensureCef, type CefState } from '../ops/cef.ts';
import { engineMemoryArgs, pageCacheArgs, pagesBinary } from '../ops/engine-render.ts';
import { partReader } from '../ops/parts.ts';

/** One framed message: its JSON, and the bytes beside it. */
export function frame(json: unknown, bytes: Uint8Array = new Uint8Array()): Buffer {
  const j = Buffer.from(JSON.stringify(json));
  return Buffer.concat([lengthOf(j), j, lengthOf(bytes), bytes]);
}

/** What a framed message says, its bytes left. */
export const spoken = (message: Buffer): unknown => JSON.parse(message.subarray(4, 4 + message.readUInt32LE(0)).toString());

/** A part's length as it is written before it. */
function lengthOf(part: Uint8Array): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(part.length);
  return b;
}

/** Who hears an ask answered in parts (`gone`): each message before the last, and whether they left. */
export type Hearing = { part(message: Buffer): void; left?: AbortSignal };

/** A page server: asks go one at a time, each answered by one framed message (its bytes as they came), the last of
 * them for an ask answered in parts. `close` resolves once it has ended. */
export type PageServer = { ask(body: unknown, hearing?: Hearing): Promise<Buffer>; close(): Promise<void> };

/** Whether nothing follows this message of an ask answered in parts. */
function ends(json: Buffer): boolean {
  const said = JSON.parse(json.toString()) as { last?: boolean; error?: string; waiting?: string };
  return !!said.last || said.error !== undefined || said.waiting !== undefined;
}

/** How long a page server told to stop (its stdin closed) has to end CEF's processes and itself before it is killed.
 * Killed, it took 3–14 s to end on Windows and CEF's processes with it (#1550); told, it ends them at once. */
const STOPPING_MS = 2000;

/** How long a page process has to answer one ask, its start and a page's first load included. An ask names the few
 * milliseconds it may draw for, so one that takes this long is stuck: it is ended, the ask fails, and the next ask
 * starts another. Asks go one at a time, so every page of the project would wait behind it. */
export const ANSWER_MS = 60_000;

/** Windows' exit for a process whose DLL the loader did not find (STATUS_DLL_NOT_FOUND, 0xC0000135), as Node reports
 * it either way round. The process writes nothing: the only DLL a page server can miss is CEF's. */
const DLL_NOT_FOUND = [0xc0000135, 0xc0000135 - 2 ** 32];

/** Why a page server stopped, said to the preview (#1548): its exit and the last line it wrote; a missing libcef.dll
 * by name, where Windows says nothing else. (On Linux the loader writes which library it did not find.) */
export function stoppedWhy(code: number | null, stderr: string, platform: string = process.platform): string {
  if (platform === 'win32' && code !== null && DLL_NOT_FOUND.includes(code))
    return "the page server could not start: libcef.dll was not found. Set MOGA_CEF_PATH to CEF's folder (engine/README.md)";
  return `the page server stopped (${code}): ${stderr.trim().split('\n').at(-1) ?? ''}`;
}

/** Starts `command` as a page server (`moga-gpu --pages <dir>`, or a stand-in in tests). */
export function pageServer(command: string, args: string[], cwd: string, env?: () => Record<string, string>, answerMs = ANSWER_MS): PageServer {
  let child: ChildProcessWithoutNullStreams | null = null;
  let waiting: { resolve(b: Buffer): void; reject(e: Error): void; part?(b: Buffer): void } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let closed = false;
  let stderr = '';
  const fail = (e: Error) => {
    const w = waiting;
    waiting = null;
    child = null;
    w?.reject(e);
  };
  const start = () => {
    const c = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: env ? { ...process.env, ...env() } : process.env,
      windowsHide: true,
    });
    // an answer is two parts, its JSON and its bytes, handed on framed as they came
    let json: Buffer | null = null;
    c.stdout.on(
      'data',
      partReader((part) => {
        if (!json) {
          json = part;
          return;
        }
        const said = json;
        const whole = Buffer.concat([lengthOf(said), said, lengthOf(part), part]);
        json = null;
        if (child !== c) return; // one given up as stuck, answering after all: the ask out now is another's
        const w = waiting;
        if (w?.part && !ends(said)) return w.part(whole);
        waiting = null;
        w?.resolve(whole);
      }),
    );
    c.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
    c.on('error', (e) => fail(e));
    c.on('exit', (code) => {
      if (child === c) fail(new Error(stoppedWhy(code, stderr)));
    });
    c.stdin.on('error', () => {});
    return c;
  };
  return {
    ask(body, hearing) {
      const run = queue.then(
        () =>
          new Promise<Buffer>((resolve, reject) => {
            if (closed) return reject(new Error('page server closed'));
            if (hearing?.left?.aborted) return reject(new Error('nobody waits for these pages'));
            child ??= start();
            const c = child;
            const stuck = setTimeout(() => {
              fail(new Error(`the page server did not answer in ${answerMs / 1000} s`));
              c.kill();
            }, answerMs);
            // its last message still comes, and is waited for: the next ask's answers are not taken for this one's
            const leave = () => c.stdin.write(frame({ stop: true }));
            hearing?.left?.addEventListener('abort', leave);
            const done =
              <T>(tell: (v: T) => void) =>
              (v: T) => {
                clearTimeout(stuck);
                hearing?.left?.removeEventListener('abort', leave);
                tell(v);
              };
            const part = (b: Buffer) => {
              stuck.refresh();
              if (!hearing?.left?.aborted) hearing?.part(b);
            };
            waiting = {
              resolve: done(resolve),
              reject: done(reject),
              part: (body as { gone?: unknown }).gone ? part : undefined,
            };
            c.stdin.write(frame(body));
          }),
      );
      queue = run.catch(() => {});
      return run;
    },
    close() {
      closed = true;
      const c = child;
      fail(new Error('page server closed'));
      if (!c || c.exitCode !== null || c.signalCode !== null) return Promise.resolve();
      return new Promise<void>((done) => {
        const killing = setTimeout(() => c.kill(), STOPPING_MS);
        c.once('exit', () => {
          clearTimeout(killing);
          done();
        });
        // told to stop: moga-gpu ends CEF's processes, then itself (engine/src/bin/moga-gpu.rs `pages`)
        c.stdin.end();
      });
    },
  };
}

// As for a project's still engine (ops/engine-session.ts), keep it warm through a burst of edits.
export const PAGE_IDLE_MS = 30_000;
/** How long the pages that say what they draw stay where they are: while a person looks at a frame, the next hover finds
 * its page there, and does not wait for a process to start and the page to get to the frame again. */
export const ASKED_IDLE_MS = 300_000;

/** Keep one relay while anyone is drawing. A retiring relay owns its own pipes and cannot
 * answer a later request. Project shutdown also waits for any relay already retiring. */
export function releaseIdlePages(start: () => PageServer, idleMs = PAGE_IDLE_MS): PageServer {
  let current: PageServer | undefined;
  let idle: NodeJS.Timeout | undefined;
  let users = 0;
  let closed = false;
  const retiring = new Set<Promise<void>>();
  function retire() {
    if (!current) return;
    const done = current.close();
    current = undefined;
    retiring.add(done);
    void done.then(() => retiring.delete(done));
  }
  return {
    async ask(body, hearing) {
      if (closed) throw new Error('page server closed');
      clearTimeout(idle);
      const server = (current ??= start());
      users++;
      try {
        return await server.ask(body, hearing);
      } finally {
        users--;
        if (!closed && !users) idle = setTimeout(retire, idleMs).unref();
      }
    },
    async close() {
      closed = true;
      clearTimeout(idle);
      retire();
      await Promise.all(retiring);
    },
  };
}

/** A project's page servers: one draws the preview's pages, the other is asked what a page draws in a place (`parts`).
 * That steps a page of its own to its frame, seconds into a long one, and a page server answers one ask at a time: in
 * one process every frame of the preview would wait behind it, and a page stuck there would end the preview's too. Each
 * starts with its first ask and is released on its own. */
export type ProjectPages = { draws: PageServer; asked: PageServer; close(): Promise<void> };
export function projectPages(start: () => PageServer): ProjectPages {
  const [draws, asked] = [releaseIdlePages(start), releaseIdlePages(start, ASKED_IDLE_MS)];
  return { draws, asked, close: () => Promise.all([draws.close(), asked.close()]).then(() => {}) };
}

const servers = new Map<string, ProjectPages>();

/** The page servers of the project in `dir`; undefined when no moga-gpu is built. */
export function pagesFor(dir: string): ProjectPages | undefined {
  const key = path.resolve(dir);
  if (!servers.has(key)) {
    if (!fs.existsSync(pagesBinary())) return undefined;
    // the CEF found (downloaded, or named by MOGA_CEF_PATH or CEF_PATH) on the page server's library path, so a build
    // whose libcef is not beside it (a shared cargo target folder) still starts
    const env = () => {
      const found = cefFound();
      return found ? cefEnv(found) : {};
    };
    servers.set(
      key,
      projectPages(() => pageServer(pagesBinary(), ['--pages', key, ...pageCacheArgs(key), ...engineMemoryArgs()], key, env)),
    );
  }
  return servers.get(key);
}

/** While CEF is still coming, what the preview is told instead of pages (and getting it started);
 * undefined once it is there. A try that failed or was cancelled is told once, and the next ask starts another. */
let told: CefState | undefined;
export function pagesWaiting(): Buffer | undefined {
  if (!downloadsCef()) return undefined;
  const s = cefState();
  if (s.state === 'ready') return undefined;
  if ((s.state === 'failed' || s.state === 'cancelled') && told !== s) {
    told = s;
    return frame({ error: s.state === 'failed' ? s.error : 'getting Chromium for <Html> pages was cancelled' });
  }
  ensureCef().catch(() => {}); // its end is told through cefState
  const now = cefState();
  if (now.state === 'unpacking') return frame({ waiting: 'Chromium for <Html> pages is unpacking' });
  const d = now.state === 'downloading' ? now.download : undefined;
  const progress = { done: d?.received ?? 0, total: d?.total ?? cefArchive()?.size ?? 0 };
  const pct = progress.total ? Math.floor((progress.done / progress.total) * 100) : 0;
  return frame({ waiting: `Chromium for <Html> pages is downloading (${pct}%)`, progress });
}

/** Stops the page servers of a project no longer served. */
export function closePages(dir: string) {
  const key = path.resolve(dir);
  void servers.get(key)?.close();
  servers.delete(key);
}

/** Stops every page server and waits for them (each killed past STOPPING_MS): what `moga serve` does before
 * it ends with the app (cli/moga.ts). An exit without it kills them where they stand: Node's job ends its children. */
export function endPages(): Promise<void> {
  const all = [...servers.values()];
  servers.clear();
  return Promise.all(all.map((s) => s.close())).then(() => {});
}
