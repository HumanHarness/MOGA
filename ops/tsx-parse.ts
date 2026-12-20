// Reads a MOGA 1.0 TSX file into the tree live sync carries (core/tsx-tree.ts) with the engine's own reader: the
// moga-format crate (engine/format) as Wasm, the same module in Node, the web version and any bundle of them
// (docs/decisions/web.md#tsx). Throws a TsxError for a file that is not the format: it is then held on its copy and
// not sent (docs/decisions/tsx-format.md#recommend). In Node the module is ready when this file is imported; the web
// version loads it when a project's sync starts (web/src/node/format-load.ts, through core/sync-patch.ts tsxReady).
import { tree, print, check, lines } from '../engine/format/dist/moga_format.js';
import { formatReady, loadFormat } from './format-load.ts';
import type { TsxLines, TsxTree } from '../core/tsx-tree.ts';
import { useTsxParser } from '../core/sync-patch.ts';
import { useTsxReader } from '../core/tsx-reader.ts';

export class TsxError extends Error {
  readonly code: string;
  /** where it is, in UTF-16 units from the start of the file */
  readonly at: number;
  constructor(code: string, message: string, at: number) {
    super(message);
    this.code = code;
    this.at = at;
  }
}

type Why = { code: string; message: string; at: number };

const ready = () => {
  if (!formatReady()) throw new Error('the TSX parser is still loading');
};

/** The reader's answers (its JSON) by the text read, newest last. One open of a composition reads the same file many
 * times over (read_tsx, its summary and notes, the preview's source, the timeline's rows): each read past the first
 * parses the answer, never the file, so callers still get a tree of their own to change. Only a file long enough that
 * reading it costs more than parsing its answer (from 64 KB: a few ms) is kept; together bounded by the texts' and
 * answers' length. */
// sched: exempt the same module reads in the tab, which has no accounts; a few files' answers, read again moments later
const READ_BUDGET = 64 * 2 ** 20;
const KEPT_FROM = 64 * 1024;
const answers = { tree: new Map<string, string>(), lines: new Map<string, string>() };
let held = 0;
function answer(kind: keyof typeof answers, text: string, read: () => string): string {
  if (text.length < KEPT_FROM) return read();
  const kept = answers[kind];
  const got = kept.get(text);
  if (got !== undefined) {
    kept.delete(text);
    kept.set(text, got);
    return got;
  }
  const out = read();
  const size = text.length + out.length;
  if (size > READ_BUDGET) return out;
  kept.set(text, out);
  held += size;
  // the two kinds share the budget: the one holding more answers drops its oldest
  while (held > READ_BUDGET) {
    const from = answers.tree.size >= answers.lines.size ? answers.tree : answers.lines;
    const [k, v] = from.entries().next().value!;
    from.delete(k);
    held -= k.length + v.length;
  }
  return out;
}

export function parseTsx(text: string): TsxTree {
  ready();
  const r = JSON.parse(answer('tree', text, () => tree(text))) as { tree?: TsxTree; error?: Why };
  if (r.error) throw new TsxError(r.error.code, r.error.message, r.error.at);
  return r.tree!;
}

/** Which lines write each element of `text`'s tree, in the order a walk of it depth first meets them, read by the same
 * parse as parseTsx (docs/decisions/nodes.md TB12, the code panel). Throws as parseTsx does. */
export function tsxLines(text: string, focused?: Uint32Array): TsxLines[] {
  ready();
  const r = JSON.parse(focused ? lines(text, focused) : answer('lines', text, () => lines(text))) as { lines?: TsxLines[]; error?: Why };
  if (r.error) throw new TsxError(r.error.code, r.error.message, r.error.at);
  return r.lines!;
}

/** The tree's bytes, printed by the engine: the same as core/tsx-tree.ts printTree, which the room and the Hub use. */
export function printTsx(t: TsxTree): string {
  ready();
  return print(JSON.stringify(t));
}

/** Why a file is not the format, empty when it is. */
export function checkTsx(text: string): Why[] {
  ready();
  return JSON.parse(check(text)) as Why[];
}

useTsxParser(parseTsx, loadFormat);
useTsxReader({ tree: parseTsx, lines: tsxLines });
