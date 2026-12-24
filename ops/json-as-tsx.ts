// A composition still in JSON as TSX for the engine, in the web version (server/http.ts /api/engine-source?composition=):
// one at an older version, compared with today's, or one that could not be converted when its project was opened, which
// is refused with the reason. The tracked files are written out as a project of their own, its media and fonts linked
// in from the project, converted there as a project is when it is opened (registry/convert-project.ts), and the folder
// removed again: the project itself is not changed. The desktop's converter is a program of its own (engine-render.ts),
// which a tab cannot start.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as history from './history.ts';
import { sourceFiles } from './engine-preview.ts';
import { loadFormat } from './format-load.ts';
import { forgetMemos } from './memo.ts';
import { contentHash, sha } from './package-format.ts';
import { folderFiles } from './packages.ts';
import { Project, type Target } from './project.ts';
import { convertProject } from './registry/convert-project.ts';
import { drawnLang } from './tsx-target.ts';

/** What the conversion reads of the project beside the tracked files. Its packages and pages are left out: the
 * conversion writes those, and a link would have it write into the project's own. */
const LINKED = ['media', 'fonts', 'sites', 'styles'];

/** The tracked files' text, by path: a version's, or the project's now (null). */
function filesOf(p: Project, version: string | null): [string, string][] {
  if (version === null) return history.tracked(p).map((rel) => [rel, fs.readFileSync(path.join(p.dir, rel), 'utf8')]);
  const commit = history.get(p, version);
  if (!version || commit.id !== version) throw new Error('version not found: ' + version);
  return Object.keys(commit.tree).map((rel) => {
    const body = history.show(p, version, rel);
    return [rel, typeof body === 'string' ? body : JSON.stringify(body, null, 2) + '\n'];
  });
}

/** The composition at a version, or as the project has it (null). */
export function jsonAsTsx(p: Project, composition: string, version: string | null, lang?: string): Promise<ReturnType<typeof sourceFiles>> {
  const files = filesOf(p, version);
  if (!files.some(([rel]) => rel === `compositions/${composition}.json`))
    throw new Error(`composition not found: ${composition}${version === null ? '' : ` at version ${version}`}`);
  return converted(p, files, composition, undefined, lang);
}

/** What a still, a video or a sound is made of when its target is no TSX file (web/src/engine-draw.ts): an asset, a
 * composition in another language, or one in JSON, such as an older version pinned under a name of its own. */
export function targetAsTsx(p: Project, tg: Target, theme?: 'light' | 'dark'): Promise<ReturnType<typeof sourceFiles>> {
  const doc = tg.asset ? p.assetDoc(tg.asset, tg.lang) : p.stageDoc(tg.composition || '', tg.lang);
  const name = 'drawn';
  const files = filesOf(p, null).filter(([rel]) => !rel.startsWith(`compositions/${name}.`));
  return converted(p, [...files, [`compositions/${name}.json`, JSON.stringify(doc)]], name, theme);
}

async function converted(
  p: Project,
  files: [string, string][],
  composition: string,
  theme?: 'light' | 'dark',
  lang?: string,
): Promise<ReturnType<typeof sourceFiles>> {
  await loadFormat();
  // a tab's temporary folder is there once something is written in it
  fs.mkdirSync(os.tmpdir(), { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-json-'));
  try {
    for (const [rel, text] of files) {
      const to = path.join(dir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, text);
    }
    for (const name of LINKED) {
      const from = path.join(p.dir, name);
      const to = path.join(dir, name);
      // a junction needs no rights on Windows
      if (fs.existsSync(from) && !fs.existsSync(to)) fs.symlinkSync(from, to, 'junction');
    }
    const project = new Project(dir);
    await convertProject({ project }, { only: composition, ...(theme ? { theme } : {}) });
    return withPages(p, dir, sourceFiles(path.join(dir, 'compositions', `${composition}.tsx`), undefined, drawnLang(project, lang)));
  } finally {
    forgetMemos(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The pages the conversion wrote (a code element's, a component's), kept in the project's out/ under a name of their
 * bytes, and named there by the source: they are read as it is drawn, once this throwaway project is gone. */
function withPages(p: Project, dir: string, made: ReturnType<typeof sourceFiles>): ReturnType<typeof sourceFiles> {
  const from = path.join(dir, 'pages');
  if (!fs.existsSync(from)) return made;
  const pages = Object.entries(folderFiles(from));
  const to = `out/engine/pages/${sha(contentHash(Object.fromEntries(pages.map(([f, b]) => [f, sha(b)])))).slice(0, 32)}`;
  // each file by itself: a tab closed while the folder was being stored leaves some of its files
  for (const [f, bytes] of pages) {
    const file = path.join(p.dir, to, f);
    if (fs.statSync(file, { throwIfNoEntry: false })?.size === bytes.length) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  const files = Object.fromEntries(Object.entries(made.files).map(([f, text]) => [f, f.endsWith('.tsx') ? text.replaceAll('"pages/', `"${to}/`) : text]));
  return { ...made, files };
}
