// Design tokens going with what names them: the project's own tokens a composition or an asset uses, taken from one
// project (or an unpacked bundle, laid out like one) and added to another's tokens file.
import fs from 'node:fs';
import path from 'node:path';
import type { TokenTree } from '../core/types.ts';
import { MG, REPO, type Project } from './project.ts';
import { writeFileAtomic } from './write-atomic.ts';

export const refsIn = (v: unknown, out = new Set<string>()): Set<string> => {
  if (typeof v === 'string') for (const m of v.matchAll(/\{([^{}\s]+)\}/g)) out.add(m[1]);
  else if (Array.isArray(v)) v.forEach((x) => refsIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => refsIn(x, out));
  return out;
};
const nodeAt = (tree: TokenTree, ref: string): unknown => ref.split('.').reduce<any>((n, k) => (n && typeof n === 'object' ? n[k] : undefined), tree);
const setAt = (tree: TokenTree, ref: string, v: unknown) => {
  const ks = ref.split('.');
  let n: any = tree;
  for (const k of ks.slice(0, -1)) n = n[k] && typeof n[k] === 'object' ? n[k] : (n[k] = {});
  n[ks.at(-1)!] = v;
};
/** Every token MOGA itself defines (M3 Expressive's and video's): these never travel. */
export const kitTokens = () =>
  MG.flattenTokens(
    MG.mergeTokens(
      JSON.parse(fs.readFileSync(path.join(REPO, 'tokens/m3e.json'), 'utf8')),
      JSON.parse(fs.readFileSync(path.join(REPO, 'tokens/tokens.json'), 'utf8')),
    ),
  );
/**
 * The token nodes from `p` that `v` names and `known` lacks, with the ones those alias in turn: a project's own
 * colours ({brand.*}), a site's ({site.<name>.*}), a taste's.
 */
export function tokensNeeded(p: Project, v: unknown, known: Record<string, unknown>): TokenTree {
  const tree = p.tokens();
  const out: TokenTree = {};
  const todo = [...refsIn(v)];
  const seen = new Set<string>();
  while (todo.length) {
    const ref = todo.pop()!;
    if (seen.has(ref) || ref in known) continue;
    seen.add(ref);
    const node = nodeAt(tree, ref);
    if (!node || typeof node !== 'object' || !('$value' in node)) continue;
    setAt(out, ref, node);
    todo.push(...refsIn(node));
  }
  return out;
}
export const flatRefs = (tree: TokenTree): string[] => Object.keys(MG.flattenTokens(tree));

/** Adds token nodes to the project's own tokens file (moga.json "tokens"; tokens.json when it has none). */
export function addTokens(p: Project, add: TokenTree): void {
  if (!flatRefs(add).length) return;
  if (!p.config.tokens) {
    p.config.tokens = 'tokens.json';
    const f = path.join(p.dir, 'moga.json');
    const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
    writeFileAtomic(f, JSON.stringify({ ...cfg, tokens: p.config.tokens }, null, 2) + '\n');
  }
  const f = path.resolve(p.dir, p.config.tokens);
  const own = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeFileAtomic(f, JSON.stringify(MG.mergeTokens(own, add), null, 2) + '\n');
}
