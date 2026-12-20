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
