import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { fileMemo } from '../ops/memo.ts';

/** A skill: what "/name" asks for. A guide (front matter `kind: guide`) is also listed to the agent on every turn, so it
 * reads the one that fits a film before building it (lookup skill:<name>), without anyone typing "/name". */
export type Skill = { name: string; description: string; body: string; source: 'moga' | 'project'; kind?: 'guide' };

// All projects search the same built-in skills. Share that one catalogue across their chats.
const builtInSkills = fileMemo<Skill[]>();

function readSkills(dir: string, source: Skill['source']): Skill[] {
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .map((name) => path.join(dir, name, 'SKILL.md'))
    .filter((file) => fs.existsSync(file));
  const read = (): Skill[] =>
    files.map((file) => {
      const folder = path.dirname(file);
      const raw = fs.readFileSync(file, 'utf8').replaceAll('{skill_dir}', folder);
      const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
      const head = (m ? YAML.parse(m[1]) : {}) as { name?: string; description?: string; kind?: string };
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

/** project: its folder; undefined before one is opened (MOGA's own alone). */
export function skillsFor(project: string | undefined, repo: string): Skill[] {
  const own = project === undefined ? [] : readSkills(path.join(project, 'skills'), 'project');
  return [...own, ...readSkills(path.join(repo, 'skills'), 'moga').filter((s) => !own.some((o) => o.name === s.name))].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}
