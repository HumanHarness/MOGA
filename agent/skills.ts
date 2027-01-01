import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { fileMemo } from '../ops/memo.ts';

/** A skill: what "/name" asks for. A guide (front matter `kind: guide`) is also listed to the agent on every turn, so it
 * reads the one that fits a film before building it (lookup skill:<name>), without anyone typing "/name". */
export type Skill = { name: string; description: string; body: string; source: 'moga' | 'project' | 'package'; kind?: 'guide' };

// All projects search the same built-in skills. Share that one catalogue across their chats.
const builtInSkills = fileMemo<Skill[]>();

/** The folders in a folder that hold a SKILL.md. */
const skillFolders = (dir: string): string[] =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .map((name) => path.join(dir, name))
        .filter((folder) => fs.existsSync(path.join(folder, 'SKILL.md')))
    : [];

/** The source packages here that carry a skill (packages/@scope/name/SKILL.md, ops/package-format.ts SOURCE_SKILL). */
function packageFolders(project: string): string[] {
  const dir = path.join(project, 'packages');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((scope) => scope.startsWith('@'))
    .flatMap((scope) => skillFolders(path.join(dir, scope)));
}

/** A skill's front matter. One from a package may not be YAML (a colon in its description): its lines are
 * read as they stand, as the Hub lists it, instead of stopping every conversation of the project. */
function frontMatter(text: string): { name?: string; description?: string; kind?: string } {
  try {
    return (YAML.parse(text) ?? {}) as ReturnType<typeof frontMatter>;
  } catch {
    return Object.fromEntries([...text.matchAll(/^(name|description|kind):[ \t]*(.+)$/gm)].map((l) => [l[1]!, l[2]!.trim()]));
  }
}

function readSkills(dir: string, source: Skill['source'], folders = skillFolders(dir)): Skill[] {
  const files = folders.map((folder) => path.join(folder, 'SKILL.md'));
  const read = (): Skill[] =>
    files.map((file) => {
      const folder = path.dirname(file);
      const raw = fs.readFileSync(file, 'utf8').replaceAll('{skill_dir}', folder);
      const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
      const head = m ? frontMatter(m[1]!) : {};
      return {
        name: head.name || path.basename(folder),
        description: head.description || '',
        body: (m ? m[2] : raw).trim(),
        source,
        ...(head.kind === 'guide' ? { kind: 'guide' } : {}),
      };
    });
  return source === 'moga' ? builtInSkills(dir, files, read).map((skill) => ({ ...skill })) : read();
}

/** project: its folder; undefined before one is opened (MOGA's own alone). Of two with one name the first stands: the
 * project's own, then MOGA's, then its packages': a package brought in never stands in for how MOGA's files are written. */
export function skillsFor(project: string | undefined, repo: string): Skill[] {
  const own = project === undefined ? [] : readSkills(path.join(project, 'skills'), 'project');
  const packaged = project === undefined ? [] : readSkills(path.join(project, 'packages'), 'package', packageFolders(project));
  const all = [...own, ...readSkills(path.join(repo, 'skills'), 'moga'), ...packaged];
  return [...new Map(all.reverse().map((s) => [s.name, s])).values()].sort((a, b) => a.name.localeCompare(b.name));
}
