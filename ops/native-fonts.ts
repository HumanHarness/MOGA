// The faces the stage page loads (runtime/stage.html's @fontsource sheets and runtime/m3e.css), for the native engine
// (an experiment): a manifest of each @font-face (family, weight or range, style, unicode-range) and its file as the
// page loads it (WOFF2, unpacked by the painter), written once into a folder of their own. The painter registers
// every face under its CSS family with its range, so a character finds its face as the page's fallback finds it.
// MOGA_NATIVE_FONTS names another folder (one bench/native-render/moga/fonts.py made, say).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { REPO } from './project.ts';

type Face = { family: string; weight: number[]; style: string; ranges: [number, number][]; file: string };

/** The folder holding manifest.json and the faces, made the first time it is asked for. */
export function ensureFonts(): string {
  if (process.env.MOGA_NATIVE_FONTS) return process.env.MOGA_NATIVE_FONTS;
  const stage = fs.readFileSync(path.join(REPO, 'runtime/stage.html'), 'utf8');
  const sheets = [...stage.matchAll(/href="(\.\.\/node_modules\/@fontsource\/[^"]+\.css)"/g)].map((m) => path.join(REPO, 'runtime', m[1]!));
  sheets.push(path.join(REPO, 'runtime/m3e.css'));
  const files = sheets.map((f) => fromModules(f)).filter((f): f is string => !!f);
  const hash = createHash('sha1');
  for (const f of files) hash.update(f + fs.statSync(f).mtimeMs);
  const dir = path.join(os.tmpdir(), `moga-native-fonts-${hash.digest('hex').slice(0, 12)}`);
  if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
  const tmp = `${dir}.${process.pid}.part`;
  fs.mkdirSync(tmp, { recursive: true });
  const manifest: Face[] = [];
  for (const sheet of files) {
    const css = fs.readFileSync(sheet, 'utf8');
    for (const block of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const get = (k: string) => new RegExp(`${k}\\s*:\\s*([^;]+);?`).exec(block[1]!)?.[1]?.trim();
      const src = /url\((?:'|")?([^)'"]+?\.woff2|data:font\/woff2;base64,[^)'"]+)(?:'|")?\)/.exec(block[1]!)?.[1];
      if (!src) continue;
      const data = src.startsWith('data:') ? Buffer.from(src.slice(src.indexOf(',') + 1), 'base64') : fs.readFileSync(path.resolve(path.dirname(sheet), src));
      const family = get('font-family')!.replace(/^['"]|['"]$/g, '');
      const file = `${family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(manifest.length).padStart(4, '0')}.woff2`;
      fs.writeFileSync(path.join(tmp, file), data);
      manifest.push({
        family,
        weight: (get('font-weight') ?? '400').split(/\s+/).map(Number),
        style: get('font-style') ?? 'normal',
        // U+4??: a wildcard range, U+400-4FF
        ranges: [...(get('unicode-range') ?? 'U+0-10FFFF').matchAll(/U\+([0-9A-Fa-f?]+)(?:-([0-9A-Fa-f]+))?/g)].map((m) => [
          parseInt(m[1]!.replace(/\?/g, '0'), 16),
          parseInt((m[2] ?? m[1]!).replace(/\?/g, 'F'), 16),
        ]),
        file,
      });
    }
  }
  fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(manifest));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  return dir;
}

// installed from npm, the @fontsource packages sit in a node_modules above REPO: looked for the way Node finds them
function fromModules(f: string): string | null {
  if (fs.existsSync(f)) return f;
  const rel = path.relative(REPO, f);
  if (!rel.startsWith('node_modules')) return null;
  for (let d = path.dirname(REPO); d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, rel))) return path.join(d, rel);
  return null;
}
