// The desktop's page server (docs/decisions/gpu-engine.md, "Html pages in the Studio"): the `<Html>` pages the
// engine's Wasm build cannot draw itself, drawn by `moga-gpu --pages` (CEF, off screen) in a process of its own, one
// per project, started the first time a preview asks and kept while the project is served. The engine says which
// pages a frame wanted (`pages` in a draw's answer, engine/src/outside/handed.rs); the preview posts them to
// /api/pages and hands the frames back to the engine (`outside`). Nothing here knows how a page is drawn.
//   POST /api/pages  { pages: [Wanted…], budget: ms } → the page server's answer: [u32 LE n][n bytes JSON][u32 LE m][m bytes RGBA]
//   JSON: { pages: [{ key, frame, width, height, offset, len }…], errors: [{ key, error }…] } or { error }
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE = path.resolve(import.meta.dirname, '../engine');
/** moga-gpu built with `--features cef` (MOGA_GPU, or engine/target/release); CEF found at run time through CEF_PATH. */
export const pagesBinary = () => process.env.MOGA_GPU ?? path.join(ENGINE, 'target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');

/** One framed message: its JSON, and the bytes beside it. */
export function frame(json: unknown, bytes: Uint8Array = new Uint8Array()): Buffer {
  const j = Buffer.from(JSON.stringify(json));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(j.length);
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  return Buffer.concat([head, j, len, bytes]);
}

/** A page server: asks go one at a time, each answered by one framed message (its bytes as they came). */
export type PageServer = { ask(body: unknown): Promise<Buffer>; close(): void };

/** Starts `command` as a page server (`moga-gpu --pages <dir>`, or a stand-in in tests). */
export function pageServer(command: string, args: string[], cwd: string): PageServer {
  let child: ChildProcessWithoutNullStreams | null = null;
  let buf = Buffer.alloc(0);
  let waiting: { resolve(b: Buffer): void; reject(e: Error): void } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let stderr = '';
  const fail = (e: Error) => {
    const w = waiting;
    waiting = null;
    child = null;
    buf = Buffer.alloc(0);
    w?.reject(e);
  };
  const take = () => {
    if (!waiting || buf.length < 4) return;
    const n = buf.readUInt32LE(0);
    if (buf.length < 8 + n) return;
    const m = buf.readUInt32LE(4 + n);
    if (buf.length < 8 + n + m) return;
    const whole = buf.subarray(0, 8 + n + m);
    buf = buf.subarray(8 + n + m);
    const w = waiting;
    waiting = null;
    w.resolve(Buffer.from(whole));
  };
  const start = () => {
    const c = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    c.stdout.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      take();
    });
    c.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
    c.on('error', (e) => fail(e));
    c.on('exit', (code) => {
      if (child === c) fail(new Error(`the page server stopped (${code}): ${stderr.trim().split('\n').at(-1) ?? ''}`));
    });
    c.stdin.on('error', () => {});
    return c;
  };
  return {
    ask(body) {
      const run = queue.then(
        () =>
          new Promise<Buffer>((resolve, reject) => {
            child ??= start();
            waiting = { resolve, reject };
            child.stdin.write(frame(body));
          }),
      );
      queue = run.catch(() => {});
      return run;
    },
    close() {
      const c = child;
      child = null;
      c?.stdin.end();
      c?.kill();
    },
  };
}

const servers = new Map<string, PageServer>();

/** The page server of the project in `dir`; undefined when no moga-gpu is built. */
export function pagesFor(dir: string): PageServer | undefined {
  const key = path.resolve(dir);
  if (!servers.has(key)) {
    if (!fs.existsSync(pagesBinary())) return undefined;
    servers.set(key, pageServer(pagesBinary(), ['--pages', key], key));
  }
  return servers.get(key);
}

/** Stops the page server of a project no longer served. */
export function closePages(dir: string) {
  const key = path.resolve(dir);
  servers.get(key)?.close();
  servers.delete(key);
}

process.on('exit', () => {
  for (const s of servers.values()) s.close();
});
