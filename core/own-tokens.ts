// A project's own design tokens as text: the file moga.json names, a token's value tried before it is saved, and every
// token a source names. The engine's compiler reads the same file (engine/format/src/eval/own_tokens.rs); ops/tokens.ts
// makes, changes and deletes them.
import type { TokenTree } from './types.ts';

const isTree = (v: unknown): v is TokenTree => !!v && typeof v === 'object' && !Array.isArray(v);
const parsed = (text: string): TokenTree => {
  try {
    const v: unknown = JSON.parse(text);
    return isTree(v) ? v : {};
  } catch {
    return {}; // the compiler says why, at the file
  }
};

/** The tokens file a project's moga.json names, relative to it; none when it names none. */
export function tokensFile(config: string | undefined): string | undefined {
  const at = config === undefined ? undefined : parsed(config).tokens;
  return typeof at === 'string' ? at : undefined;
}

/** A token's value held while a person drags it: light, and dark when it has one. */
export type HeldToken = { ref: string; value: unknown; dark?: unknown };

/** The project's tokens with one at another value, as saving it would write them. */
export function withHeld(text: string | undefined, held: HeldToken): string {
  const tree = parsed(text ?? '{}');
  const parts = held.ref.replace(/^\{|\}$/g, '').split('.');
  let at = tree;
  for (const k of parts.slice(0, -1)) {
    const next = Object.hasOwn(at, k) ? at[k] : undefined;
    at = isTree(next) && !('$value' in next) ? next : ((at[k] = {}) as TokenTree);
  }
  const last = parts.at(-1)!;
  const was = Object.hasOwn(at, last) && isTree(at[last]) ? at[last] : {};
  // one of the kit's the project has no value of yet: a colour, a size or a number, by its value
  const type = was.$type ?? (typeof held.value === 'number' ? 'dimension' : 'color');
  at[last] = { ...was, $type: type, $value: held.value, $extensions: { ...(was.$extensions as object), dark: held.dark } };
  return JSON.stringify(tree);
}

// `token("size.title")`, or a string
const SAID = /\btoken\(\s*(["'])\{?([A-Za-z0-9_.-]+)\}?\1\s*\)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
const NAMED = /(?<!\$)\{([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\}/g;

/** The source with each token it names put as `f` gives it: `"{brand.red}"`, alone or in a gradient, and
 * `token("size.title")`. In a string only: `{p.x}` in JSX is an expression. */
export function mapTokens(source: string, f: (name: string) => string): string {
  return source.replace(SAID, (all: string, quote: string | undefined, called: string | undefined) => {
    if (called === undefined) return all.replace(NAMED, (ref: string, name: string) => ref.replace(name, () => f(name)));
    const to = f(called);
    return to === called ? all : `token(${quote}${to}${quote})`;
  });
}

/** Every token a document's source names, as often as it does. */
export function tokensNamed(source: string): string[] {
  const out: string[] = [];
  mapTokens(source, (name) => (out.push(name), name));
  return out;
}
