// A project's own fonts (docs/decisions/web.md section 8, "a project draws only with faces it carries"): font files in
// the project's fonts/ folder, each named by an @font-face rule in fonts/fonts.css, synced like media. The stage loads
// the sheet as it loads a kept site's fonts (meta.fonts, served at /fonts/), and the engine reads the same rules, so a
// text draws the same in the Studio, in renders, on another computer and on the web. A family installed on this
// computer is never drawn from the system: `addFont` copies its files in, refusing a face whose licence forbids
// embedding it (OS/2 fsType restricted).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { faceFile, readFaces, type FontFace } from './font-file.ts';

export const FONTS_DIR = 'fonts';
export const FONTS_SHEET = 'fonts/fonts.css';

/** Where this computer keeps its installed fonts, the user's and the system's. */
export function systemFontDirs(platform = process.platform, home = os.homedir(), env = process.env): string[] {
  if (platform === 'darwin') return ['/System/Library/Fonts', '/System/Library/Fonts/Supplemental', '/Library/Fonts', path.join(home, 'Library/Fonts')];
  if (platform === 'win32') {
    const win = env.WINDIR ?? env.SystemRoot ?? 'C:\\Windows';
    return [path.join(win, 'Fonts'), ...(env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')] : [])];
  }
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.local/share/fonts'), path.join(home, '.fonts')];
}

const FONT_FILE = /\.(ttf|otf|ttc|otc)$/i;

/** The faces of the fonts under `dirs`, each with its file: read from the files' own tables (only the tables the
 * description needs), then kept until a file changes. */
const seen = new Map<string, { stamp: string; faces: FontFace[] }>();
export function installedFaces(dirs = systemFontDirs()): (FontFace & { file: string })[] {
  const out: (FontFace & { file: string })[] = [];
  const walk = (d: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && depth < 6) walk(f, depth + 1);
      else if (FONT_FILE.test(e.name)) {
        let st: fs.Stats;
        try {
          st = fs.statSync(f);
        } catch {
          continue;
        }
        const stamp = `${st.size}|${st.mtimeMs}`;
        let hit = seen.get(f);
        if (hit?.stamp !== stamp) {
          hit = { stamp, faces: describe(f, st.size) };
          seen.set(f, hit);
        }
        for (const face of hit.faces) out.push({ ...face, file: f });
      }
    }
  };
  for (const d of dirs) walk(d, 0);
  return out;
}

/** A font file's faces, reading only its headers and the name and OS/2 tables into a buffer of the file's size. */
function describe(f: string, size: number): FontFace[] {
  let fd: number | undefined;
  try {
    fd = fs.openSync(f, 'r');
    const b = Buffer.alloc(size);
    const read = (at: number, len: number) => {
      len = Math.max(0, Math.min(len, size - at));
      if (len) fs.readSync(fd!, b, at, len, at);
    };
    read(0, 12);
    const tag = b.toString('latin1', 0, 4);
    const offsets = tag === 'ttcf' ? (read(12, 4 * b.readUInt32BE(8)), Array.from({ length: b.readUInt32BE(8) }, (_, k) => b.readUInt32BE(12 + 4 * k))) : [0];
    for (const at of offsets) {
      read(at, 12);
      const n = b.readUInt16BE(at + 4);
      read(at + 12, 16 * n);
      for (let k = 0; k < n; k++) {
        const e = at + 12 + 16 * k;
        const t = b.toString('latin1', e, e + 4);
        if (t === 'name' || t === 'OS/2') read(b.readUInt32BE(e + 8), b.readUInt32BE(e + 12));
      }
    }
    return readFaces(b);
  } catch {
    return [];
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** The families the project's fonts/fonts.css names, in its order. */
export const projectFamilies = (dir: string): string[] => sheetFamilies(readSheet(dir));

/** The families the @font-face rules of a stylesheet name, in its order. */
export const sheetFamilies = (css: string): string[] => [...new Set([...css.matchAll(/font-family\s*:\s*(["']?)([^;"'}]+)\1/g)].map((m) => m[2]!.trim()))];

/** What the project's font sheet is now: another once a font is added, changed or taken out. */
export function sheetStamp(dir: string): string {
  const s = fs.statSync(path.join(dir, FONTS_SHEET), { throwIfNoEntry: false });
  return s ? `${s.mtimeMs}:${s.size}` : '';
}

const readSheet = (dir: string) => {
  try {
    return fs.readFileSync(path.join(dir, FONTS_SHEET), 'utf8');
  } catch {
    return '';
  }
};

/** The project's font sheet as the stage loads it (meta.fonts), when it has one. */
export const projectSheet = (dir: string): string | null => (fs.existsSync(path.join(dir, FONTS_SHEET)) ? `/${FONTS_SHEET}` : null);

export class FontRefused extends Error {}

// The folder and each file it receives must be owned by the project. Live sync skips links.
function fontTarget(dir: string, rel: string) {
  const file = path.join(dir, rel);
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new FontRefused('Cannot add a project font through a symbolic link');
  return file;
}

/**
 * Copies every face of `family` installed on this computer into the project's fonts/ and names each in fonts/fonts.css
 * (a face already there is kept). Refuses, copying nothing, when the family is not installed or a face of it may not be
 * embedded. Answers the files written, project-relative.
 */
export function addFont(dir: string, family: string, installed = installedFaces()): { family: string; files: string[] } {
  const want = family.trim().toLowerCase();
  const faces = installed.filter((f) => f.family.toLowerCase() === want);
  if (!faces.length) throw new FontRefused(`no font named ${family} is installed on this computer`);
  const barred = faces.filter((f) => f.licence === 'restricted');
  if (barred.length)
    throw new FontRefused(
      `${faces[0]!.family}'s licence does not allow it to be embedded (${barred.map((f) => f.style).join(', ')}), so it cannot be added to the project`,
    );
  fs.mkdirSync(fontTarget(dir, FONTS_DIR), { recursive: true });
  const sheet = fontTarget(dir, FONTS_SHEET);
  let css = readSheet(dir);
  const files: string[] = [];
  for (const f of faces) {
    const bytes = faceFile(fs.readFileSync(f.file), f.index);
    const ext = bytes.toString('latin1', 0, 4) === 'OTTO' ? '.otf' : '.ttf';
    const name = `${f.family}-${f.style}`.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-+/g, '-') + ext;
    const rel = `${FONTS_DIR}/${name}`;
    const target = fontTarget(dir, rel);
    if (!fs.existsSync(target)) fs.writeFileSync(target, bytes);
    if (!css.includes(`url("${name}")`))
      css += `@font-face {\n  font-family: "${f.family}";\n  src: url("${name}");\n  font-weight: ${f.weight};\n  font-style: ${f.italic ? 'italic' : 'normal'};\n}\n`;
    files.push(rel);
  }
  fs.writeFileSync(sheet, css);
  return { family: faces[0]!.family, files: [...files, FONTS_SHEET] };
}
