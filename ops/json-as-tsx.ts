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
import { sourceFiles, type EngineFiles } from './engine-preview.ts';
import { loadFormat } from './format-load.ts';
import { forgetMemos } from './memo.ts';
import { Project } from './project.ts';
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

export async function jsonAsTsx(p: Project, composition: string, version: string | null, lang?: string): Promise<EngineFiles> {
  const files = filesOf(p, version);
  if (!files.some(([rel]) => rel === `compositions/${composition}.json`))
    throw new Error(`composition not found: ${composition}${version === null ? '' : ` at version ${version}`}`);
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
    await convertProject({ project }, {});
    return sourceFiles(path.join(dir, 'compositions', `${composition}.tsx`), undefined, drawnLang(project, lang));
  } finally {
    forgetMemos(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
