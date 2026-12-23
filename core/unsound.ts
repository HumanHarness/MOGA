// Whether a project's document is one to show, sync or draw: a TSX composition or JSON that does not parse, or is empty
// where it has to hold something, is a version in the history and nothing else (docs/decisions/shared-serve.md#written).
import { jsonDocument, parseFile } from './sync-patch.ts';
import { isTree, isTsxPath } from './tsx-tree.ts';

/** TypeScript's and JavaScript's project settings: named .json, written as JSON with comments. */
const JSONC = /(^|\/)[jt]sconfig(\.[^/]+)?\.json$/;
/** Why a file is held: it does not parse, or it is empty where it was not. */
export type HeldWhy = 'parse' | 'empty';

/** Whether a document's text, read as v (core/sync-patch.ts parseFile), is not one to sync or show as it is: it does not
 * parse, or it is empty where it has to hold something. */
export function unsound(f: string, v: unknown, text: string): HeldWhy | null {
  if (isTsxPath(f)) return !isTree(v) ? 'parse' : text.trim() ? null : 'empty';
  // a JSON document's value is its own text only when it does not parse (a JSON string parses to its contents);
  // TypeScript's settings, which allow comments and trailing commas (JSONC), are text
  return jsonDocument(f) && v === text && !JSONC.test(f) ? (text ? 'parse' : 'empty') : null;
}
/** `unsound` of a file's bytes; false for anything that is no document. */
export const unreadable = (f: string, body: Uint8Array): boolean => {
  if (!isTsxPath(f) && !jsonDocument(f)) return false;
  const text = new TextDecoder().decode(body);
  return !!unsound(f, parseFile(f, text), text);
};
