/** Both the source stage and Vite's built stage, which adds crossorigin and combines the sheets. */
export function stageStyles(html: string, page: URL): string[] {
  const links: string[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\srel=["']stylesheet["']/i.test(tag)) continue;
    const href = /\shref=["']([^"']+)["']/i.exec(tag)?.[1];
    if (href) links.push(new URL(href, page).href);
  }
  return links;
}

export function sourceChars(files: Record<string, string>) {
  const chars = new Set<number>();
  for (const text of Object.values(files)) {
    // A leading description can mention glyphs the layer never draws. Once code begins,
    // even a line starting with // can belong to a template literal or JSX text.
    const body = text.replace(/^(?:\s*\/\/[^\r\n\u2028\u2029]*)+/, '');
    for (const ch of body) chars.add(ch.codePointAt(0)!);
  }
  return chars;
}

export function coversSource(ranges: [number, number][], chars: Set<number>) {
  if (!ranges.length) return true;
  for (const c of chars) if (ranges.some(([a, b]) => a <= c && c <= b)) return true;
  return false;
}

/** A style sheet MOGA ships, by the name a page written by the converter has for it (engine/convert-core.ts hostPage):
 * its text, with its files' whole addresses; null for one it does not. */
export type MogaSheets = (name: string) => Promise<string | null>;

const FACE = /@font-face\s*\{[^}]*\}/g;
/** The name a page has for one of MOGA's sheets, wherever MOGA was installed when the page was written. */
export const mogaSheet = (path: string) => /(?:^|\/)(?:node_modules\/(@fontsource\/[\w-]+\/\d+\.css)|runtime\/(m3e\.css))$/.exec(path)?.slice(1).find(Boolean);

/** MOGA's sheets out of the ones its stage page links, which a build puts together in one file. */
export function mogaSheets(stage: string): MogaSheets {
  let all: Promise<{ faces: { of: string; text: string }[]; rest: string }> | undefined;
  const load = async () => {
    const page = new URL(stage);
    const read = async (href: string) => {
      const r = await fetch(href);
      if (!r.ok) throw new Error(`${href}: HTTP ${r.status}`);
      return { text: await r.text(), at: r.url || href };
    };
    const faces: { of: string; text: string }[] = [];
    let rest = '';
    for (const href of stageStyles((await read(page.href)).text, page)) {
      const { text, at } = await read(href);
      const whole = text.replace(/url\(\s*(["']?)(?!data:)([^)"']+)\1\s*\)/g, (_, __, u: string) => `url("${new URL(u, at).href}")`);
      rest += whole.replace(FACE, (face) => {
        const prop = (name: string) => new RegExp(`[{;]\\s*${name}\\s*:\\s*["']?([^;}"']+)`).exec(face)?.[1]?.trim() ?? '';
        // M3 Expressive's own faces are written into its sheet, and stay with it
        if (!/url\(\s*["']?(?!["']?data:)/.test(face)) return face;
        // the first file is the one a browser takes (a small one is written in): the older format after it goes
        const one = face.replace(/(url\([^)]*\)\s*(?:format\([^)]*\))?)(?:\s*,\s*url\([^)]*\)\s*(?:format\([^)]*\))?)+/, '$1');
        if (!/italic|oblique/.test(prop('font-style')))
          faces.push({ of: `@fontsource/${prop('font-family').toLowerCase().replace(/\s+/g, '-')}/${prop('font-weight') || 400}.css`, text: one });
        return '';
      });
    }
    return { faces, rest };
  };
  return async (name) => {
    all ??= load();
    all.catch(() => (all = undefined));
    const { faces, rest } = await all;
    if (name === 'm3e.css') return rest;
    const found = faces.filter((f) => f.of === name);
    return found.length ? found.map((f) => f.text).join('\n') : null;
  };
}
