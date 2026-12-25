// The TSX format's 4.0 → 5.0 step (docs/decisions/tsx-format.md#versions): a project says which web domains its
// `<Html>` pages read from (core/page-domains.ts). One from before could not say it, so it is given those its pages
// write out, once, and whoever opens it is shown them as any project's. Only what is written is known: an address a
// script works out as it runs, or one a file on the web names, is refused, and named, until a person adds it. Pure.
import { MOST_DOMAINS, domainsIn, pageDomain, THREE } from './page-domains.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';

const TEXT = /\.(html?|css|m?js|svg)$/i;
/** Where a project keeps its pages, and those its components and packages bring. */
const PAGES = /^(pages|components|packages)\//;

/** Every `<Html>` of a tree, by what it writes out. */
function htmls(tree: TsxTree): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  const walk = (e: TsxEl) => {
    if (e.tag === 'Html') out.push(e.attrs);
    e.children.forEach(walk);
  };
  tree.root.forEach(walk);
  return out;
}

const literal = (v: string | undefined) => /^\{?\s*(["'`])([^"'`]*)\1\s*\}?$/.exec(v ?? '')?.[2];

/** Which of a project's files its pages are read from: none when it has no `<Html>`. */
function pageTexts(trees: Iterable<TsxTree>): (path: string) => boolean {
  const all = [...trees].flatMap(htmls);
  const at = all.flatMap((a) => literal(a.src)?.replace(/^(\.\/)+/, '') ?? []);
  // beside a page kept elsewhere; one at the root stands alone, as beside it is the whole project
  const folders = at.map((src) => src.slice(0, src.lastIndexOf('/') + 1)).filter((f) => f && !PAGES.test(f));
  return (path) => all.length > 0 && TEXT.test(path) && (PAGES.test(path) || at.includes(path) || folders.some((f) => path.startsWith(f)));
}

/** A string, or a comment to leave out: a string is met first, so `https://` in one is no comment. */
const SCRIPT = /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*/g;
const uncommented = (js: string) => js.replace(SCRIPT, (_, text?: string) => text ?? ' ');
/** Markup that names an address and loads nothing from it. */
const LINKS = /<!--[\s\S]*?-->|<(?:a|area|form|base|meta)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
/** An address where a page writes one to load: a whole string, an attribute, a `url()`, a further file of a `srcset`. */
const ADDRESS = /(?:["'`(=]\s*|,\s+)(https:\/\/[^\s"'`)<>\\]+)/gi;
/** In a script file, which may be a library with links to its own pages in it: what is imported or fetched, or is a file. */
const LOADED = /(?:\bimport\s*\(?|\bfrom|\bfetch\s*\(|\bnew\s+(?:URL|Request|Audio)\s*\(|\.(?:src|href)\s*=)\s*["'`]$/;
const FILE = /\.(?:png|jpe?g|webp|avif|gif|svg|json|glb|gltf|bin|hdr|exr|ktx2|woff2?|ttf|otf|mp4|webm|mp3|wav|css|m?js|wasm|glsl|frag|vert|txt|csv)(?:[?#]|$)/i;

/** The addresses on the web a file of a page writes out to load. */
function addresses(path: string, text: string): string[] {
  const script = /\.m?js$/i.test(path);
  const markup = /\.(html?|svg)$/i.test(path);
  const css = (sheet: string) => sheet.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const inside = (_: string, open: string, tag: string, body: string) => open + (/script/i.test(tag) ? uncommented(body) : css(body));
  const read = script ? uncommented(text) : markup ? text.replace(LINKS, ' ').replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(?=<\/\2)/gi, inside) : css(text);
  return [...read.matchAll(ADDRESS)].flatMap((m) => {
    const at = m[1]!;
    const before = read.slice(Math.max(0, m.index - 40), m.index + m[0].length - at.length).trimEnd();
    if (THREE.some((t) => at.startsWith(t)) || (script && !LOADED.test(before) && !FILE.test(at))) return [];
    return [at];
  });
}

/** A project's files beside its TSX: their paths, and the text of one (undefined where it is not here). */
export type PageFiles = { paths: Iterable<string>; read: (path: string) => string | undefined };

/** A project's moga.json with the domains its pages write out beside those it names, as many as a project may name. */
export function withDomains<C extends object>(config: C, trees: TsxTree[], files: PageFiles): C {
  const found = [...files.paths].filter(pageTexts(trees)).flatMap((path) => addresses(path, files.read(path) ?? ''));
  // a page on the web itself, and an address handed to a page as a value
  for (const a of trees.flatMap(htmls)) found.push(...Object.values(a).flatMap((v) => (/^https:\/\//i.test(literal(v) ?? '') ? [literal(v)!] : [])));
  const named = found.flatMap((at) => {
    try {
      const domain = pageDomain(at);
      // the sheets of Google Fonts name their files at another domain, which no page writes out
      return domain === 'fonts.googleapis.com' ? [domain, 'fonts.gstatic.com'] : [domain];
    } catch {
      return [];
    }
  });
  const was = domainsIn(config);
  const all = [...was, ...[...new Set(named)].sort().filter((d) => !was.includes(d))].slice(0, MOST_DOMAINS).sort();
  return all.length ? { ...config, pageDomains: all } : config;
}
