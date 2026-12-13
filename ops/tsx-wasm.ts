// The engine's own reading of the TSX format (engine/format, the moga-format crate, as Wasm): a file read into the
// tree live sync carries, printed back, and checked, the same as ops/tsx-parse.ts and core/tsx-tree.ts byte for byte
// (test/format-wasm.test.ts). Built by scripts/format-wasm.ts into engine/format/pkg/; it is to replace the oxc
// stand-in in the web version (no 256 MB of parser memory) and then on the desktop.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TsxTree } from '../core/tsx-tree.ts';
import { TsxError } from './tsx-parse.ts';

type Format = {
  initSync: (m: { module: BufferSource }) => unknown;
  tree: (text: string) => string;
  print: (tree: string) => string;
  check: (text: string) => string;
};

export const FORMAT_PKG = path.resolve(import.meta.dirname, '../engine/format/pkg');
let format: Format | null = null;

/** Loads the Wasm once (Node: from engine/format/pkg). Throws, saying how to build it, when it is not built. */
export async function loadFormat(): Promise<void> {
  if (format) return;
  const js = path.join(FORMAT_PKG, 'moga_format.js');
  if (!fs.existsSync(js)) throw new Error('engine/format/pkg is not built: node scripts/format-wasm.ts');
  const m = (await import(pathToFileURL(js).href)) as Format;
  m.initSync({ module: fs.readFileSync(path.join(FORMAT_PKG, 'moga_format_bg.wasm')) });
  format = m;
}

const loaded = (): Format => {
  if (!format) throw new Error('the TSX format is still loading');
  return format;
};

/** A file read into its tree; a TsxError (code, message, where in UTF-16 units) for a file that is not the format. */
export function treeOf(text: string): TsxTree {
  const r = JSON.parse(loaded().tree(text)) as { tree?: TsxTree; error?: { code: string; message: string; at: number } };
  if (r.error) throw new TsxError(r.error.code, r.error.message, r.error.at);
  return r.tree!;
}

/** The tree's bytes, in the one canonical layout. */
export const printOf = (tree: TsxTree): string => loaded().print(JSON.stringify(tree));

/** Why a file is not the format, empty when it is. */
export const checkOf = (text: string): { code: string; message: string; at: number }[] => JSON.parse(loaded().check(text));
