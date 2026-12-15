// The faces the engine draws with: the ones the stage loads, read from the stylesheets runtime/stage.html links
// (fontsource's Roboto, Noto Sans SC, Noto Serif and JetBrains Mono, Google Sans Flex in runtime/m3e.css, and Noto
// Color Emoji in runtime/emoji.css), each
// with its @font-face family, weight, style and unicode-range, so the engine picks a face for each character as the
// browser does (Fontique's overrides; engine/src/lib.rs add_font). The engine reads WOFF2 itself. Like the stage
// (runtime/fonts-load.ts), only the subsets the text uses are loaded.
import fs from 'node:fs';
import path from 'node:path';

const RUNTIME = path.join(import.meta.dirname, '..', 'runtime');

/** `weight` is absent for a variable face that covers a range of weights. */
export type Face = { file: string; family: string; ranges: [number, number][]; weight?: number; italic?: boolean };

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

/** The stylesheets the stage links, in order. */
function stylesheets(): string[] {
  const html = fs.readFileSync(path.join(RUNTIME, 'stage.html'), 'utf8');
  return [...html.matchAll(/<link rel="stylesheet" href="([^"]+\.css)"/g)].map((m) => path.resolve(RUNTIME, m[1]!));
}

/**
 * Writes the faces into `dir` with a faces.json the engine reads (moga-gpu --faces); answers that file. With `text`,
 * a face split by unicode-range is kept only when the text uses a character in its range. `sheets` are more
 * stylesheets after the stage's (a project's fonts/fonts.css).
 */
export function writeFaces(dir: string, text?: string, sheets: string[] = []): string {
  fs.mkdirSync(dir, { recursive: true });
  const used = text === undefined ? undefined : [...new Set([...text].map((c) => c.codePointAt(0)!))];
  const faces: Face[] = [];
  for (const sheet of [...stylesheets(), ...sheets]) {
    const css = fs.readFileSync(sheet, 'utf8');
    for (const m of css.matchAll(/@font-face\s*\{([\s\S]*?)\}/g)) {
      const block = m[1]!;
      const family = /font-family:\s*['"]?([^;'"]+)['"]?;/.exec(block)?.[1]?.trim();
      if (!family) continue;
      const range = /unicode-range:([^;]*);/.exec(block)?.[1];
      const ranges = range ? unicodeRanges(range) : [];
      if (used && ranges.length && !used.some((c) => ranges.some(([a, b]) => c >= a && c <= b))) continue;
      const data = /base64,([^)]+)\)/.exec(block)?.[1];
      const url = /url\(['"]?([^)'"]+\.(?:woff2|ttf|otf))['"]?\)/.exec(block)?.[1];
      if (!data && !url) continue;
      const weights = (/font-weight:\s*([^;]+);/.exec(block)?.[1] ?? '400').trim().split(/\s+/);
      const file = path.join(dir, `${family.replace(/\W+/g, '-').toLowerCase()}-${faces.length}${data ? '.woff2' : path.extname(url!)}`);
      fs.writeFileSync(file, data ? Buffer.from(data, 'base64') : fs.readFileSync(path.resolve(path.dirname(sheet), url!)));
      faces.push({
        file,
        family,
        ranges,
        ...(weights.length === 1 ? { weight: Number(weights[0]) } : {}),
        ...(/font-style:\s*italic/.test(block) ? { italic: true } : {}),
      });
    }
  }
  const list = path.join(dir, 'faces.json');
  fs.writeFileSync(list, JSON.stringify(faces, null, 1));
  return list;
}
