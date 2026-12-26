// The hash of an `<Html>` page's folder, as the engine names the page's kept frames with it (engine/src/outside/mod.rs
// `folder_hash`, `frame_name`; docs/decisions/gpu-engine.md, "Html frames kept"): every file in the folder of the
// page's src, by its path there ('/' between names) and the XXH3-128 of its bytes, in the order of their paths compared
// name by name. Hidden files, `node_modules` and the project's own `out/` are left out, as the desktop's engine leaves
// them (cache.rs). A host whose engine has pages handed in (the web) works it out here and gives it to the engine
// (`pageFolders`); the desktop's engine hashes the folder itself. Both come to the same names, so a page frame kept on
// one computer is found on another.
import fs from 'node:fs';
import path from 'node:path';
import { createXXHash128, xxhash128 } from 'hash-wasm';
import { domainsIn } from '../core/page-domains.ts';

/** A file hashed before, by its size and time: hashed again only when either changes. One still being hashed is not
 * read twice: a preview waits a moment for a large one, goes on without, and asks again. */
const seen = new Map<string, { size: number; time: number; hash: Promise<string> }>();

/** A larger file (a video beside the page) is hashed a piece at a time: read whole it held up everything else the
 * server answers, about a second a GiB, and past 2 GiB Node does not read it at all. */
const PIECE = 16 * 2 ** 20;

async function fileHash(file: string, size: number): Promise<string> {
  if (size <= PIECE) return xxhash128(fs.readFileSync(file));
  const hash = await createXXHash128();
  const piece = Buffer.allocUnsafe(PIECE);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const n = fs.readSync(fd, piece, 0, PIECE, null);
      if (!n) return hash.digest('hex');
      hash.update(piece.subarray(0, n));
      await new Promise((go) => setTimeout(go));
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** XXH3-128 as hex (big-endian, as the engine prints it) to its 16 bytes little-endian, as the engine feeds a u128. */
const le = (hex: string) => {
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = parseInt(hex.slice(30 - 2 * i, 32 - 2 * i), 16);
  return b;
};

/** Paths compared name by name, as Rust's `Path` orders them: "a/x" before "a-b/x", though '-' sorts before '/'. */
const byNames = (a: string, b: string) => {
  const x = a.split('/'),
    y = b.split('/');
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return x.length - y.length;
};

/** The folder hash of files given as (path in the folder, XXH3-128 hex of the bytes). */
export async function folderHashOf(files: [string, string][]): Promise<string> {
  const sorted = [...files].sort((a, b) => byNames(a[0], b[0]));
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [p, h] of sorted) parts.push(enc.encode(p), new Uint8Array([0]), le(h));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return xxhash128(all);
}

/** What the domains a project's pages may read from are hashed as, beside a page's files (cache.rs says the same): no
 * file has this name on Windows, and MOGA makes none. */
const DOMAINS = ':page-domains';
const readText = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** Whether a page's frames may be kept, as the engine decides it (engine/src/outside/mod.rs `kept`): not one on the web,
 * nor one made in the project's out/, in any letter case. */
export const pageKept = (src: string): boolean => !/^(\.\/)*(https?:|out\/)/i.test(src);

/** The hash of the folder of the page `src` (relative to the project), or null for a page whose frames are not kept
 * (on the web: an http(s) src; made in the project's out/) or that is not in the project. */
export async function pageFolderHash(projectDir: string, src: string): Promise<string | null> {
  if (!pageKept(src)) return null;
  const base = path.resolve(projectDir);
  const file = path.resolve(base, src);
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) return null;
  const folder = path.dirname(file);
  const out = path.join(base, 'out');
  const files: [string, string][] = [];
  const walk = async (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.name.startsWith('.') || e.name === 'node_modules' || abs === out) continue;
      if (e.isDirectory()) await walk(abs);
      else if (e.isFile()) {
        const st = fs.statSync(abs);
        let s = seen.get(abs);
        if (!s || s.size !== st.size || s.time !== st.mtimeMs) {
          seen.set(abs, (s = { size: st.size, time: st.mtimeMs, hash: fileHash(abs, st.size) }));
          // one that could not be read is tried again
          s.hash.catch(() => seen.delete(abs));
        }
        files.push([path.relative(folder, abs).split(path.sep).join('/'), await s.hash]);
      }
    }
  };
  await walk(folder);
  // what the project lets its pages read from the web decides what they show, as their files do
  const domains = domainsIn(JSON.parse(readText(path.join(base, 'moga.json')) ?? 'null'));
  if (domains.length) files.push([DOMAINS, await xxhash128(domains.join('\n'))]);
  return folderHashOf(files);
}
