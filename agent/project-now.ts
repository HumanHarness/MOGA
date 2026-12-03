// What a message says of the project when the person is on no composition (DP8): how much it holds, and the
// compositions by name, so a first turn starts from what is there instead of looking for it. A new project holds
// nothing, and the agent is told so: with no word on it, a model looks at the frame, lists the files and searches
// before it answers "hello" (live, deepseek-v4.1-flash on the web version).
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '../ops/project.ts';
import { mediaKind } from '../ops/references.ts';

/** How many compositions a message names; the rest are counted. */
const NAMED = 20;

function mediaCount(dir: string): number {
  let n = 0;
  const walk = (d: string) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (mediaKind(e.name)) n++;
    }
  };
  walk(path.join(dir, 'media'));
  return n;
}

/** <project-now>: the project's compositions (name, length, size), how many assets and media files it has, and for an
 * empty one that there is nothing to read yet and where to start. */
export function projectNow(project: Project): string {
  const comps = project.list('compositions');
  const assets = project.list('assets').length;
  const media = mediaCount(project.dir);
  const head = `<project-now compositions="${comps.length}" assets="${assets}" media="${media}">`;
  if (!comps.length && !assets && !media)
    return `${head}
This project is new and empty: no composition, asset, media file or frame yet, so there is nothing to look at, list, search or read. Do not explore it.
Answer a greeting or a question in words. To make something, ask what is open (ask_person) or start it: new_composition, then add its elements with patch_composition.
</project-now>`;
  const lines = comps.slice(0, NAMED).map((name) => {
    try {
      const m = (project.get('compositions', name) as { meta?: { duration?: number; width?: number; height?: number; title?: string } }).meta ?? {};
      return `- ${name}${m.title && m.title !== name ? ` "${m.title}"` : ''}${m.duration ? ` ${m.duration}s` : ''}${m.width ? ` ${m.width}x${m.height}` : ''}`;
    } catch {
      return `- ${name}`;
    }
  });
  if (comps.length > NAMED) lines.push(`- … ${comps.length - NAMED} more (search kind composition)`);
  const note = comps.length
    ? 'The person has no composition open: when they ask about one, it is one of these (get_composition reads it).'
    : 'No composition yet: new_composition starts one.';
  return `${head}\n${[...lines, note].join('\n')}\n</project-now>`;
}
