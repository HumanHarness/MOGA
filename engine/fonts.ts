// The faces the engine draws with: the ones the stage loads (runtime/m3e.css, Google Sans Flex as WOFF2 subsets in
// data URLs), each with its @font-face family and unicode-range, so the engine picks a face for each character as the
// browser does (Fontique's unicode_range override; engine/src/lib.rs add_font). The engine reads WOFF2 itself.
import fs from 'node:fs';
import path from 'node:path';

const CSS = path.join(import.meta.dirname, '..', 'runtime', 'm3e.css');

export type Face = { file: string; family: string; ranges: [number, number][] };

/** CSS unicode-range (`U+0-FF, U+131, U+4??`) as inclusive code point ranges. */
export function unicodeRanges(css: string): [number, number][] {
  return css
    .split(',')
    .map((s) => s.trim().replace(/^U\+/i, ''))
    .filter(Boolean)
    .map((s): [number, number] => {
      if (s.includes('?')) return [parseInt(s.replace(/\?/g, '0'), 16), parseInt(s.replace(/\?/g, 'F'), 16)];
      const [a, b] = s.split('-');
      return [parseInt(a!, 16), parseInt(b ?? a!, 16)];
    });
}

/** Writes the faces into `dir` with a faces.json the engine reads (moga-gpu --faces); answers that file. */
export function writeFaces(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const css = fs.readFileSync(CSS, 'utf8');
  const faces: Face[] = [];
  for (const m of css.matchAll(/@font-face\s*\{([\s\S]*?)\}/g)) {
    const block = m[1]!;
    const data = /base64,([^)]+)\)/.exec(block)?.[1];
    const family = /font-family:\s*['"]?([^;'"]+)['"]?;/.exec(block)?.[1]?.trim();
    if (!data || !family) continue;
    const range = /unicode-range:([^;]*);/.exec(block)?.[1];
    const file = path.join(dir, `${family.replace(/\W+/g, '-').toLowerCase()}-${faces.length}.woff2`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    faces.push({ file, family, ranges: range ? unicodeRanges(range) : [] });
  }
  if (!faces.length) throw new Error(`no faces in ${CSS}`);
  const list = path.join(dir, 'faces.json');
  fs.writeFileSync(list, JSON.stringify(faces, null, 1));
  return list;
}
