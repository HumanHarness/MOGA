// The files under media/ as the agent is told them in a mode's prompt: one line each, with its length and what it
// shows where someone described it, and whether its speech is written down (transcript reads it); a kept model's folder or any other kept file is one line (ops/kept-files.ts).
import { halfCopy } from '../ops/rel.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '../ops/project.ts';
import { mediaKind, probeReference } from '../ops/references.ts';
import { keptLine } from '../ops/kept-files.ts';
import { transcribedPaths } from '../ops/transcripts.ts';
import { describedLine, descriptionOf, readDescriptions } from '../ops/descriptions.ts';

/** The files under media/, one line each: path, length, and what it shows where someone described it. */
export function mediaLines(project: Project): string {
  const out: string[] = [];
  const all = readDescriptions(project);
  const written = transcribedPaths(project.dir);
  const walk = (d: string) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      if (halfCopy(e.name)) continue;
      const f = path.join(d, e.name);
      const kept = keptLine(project.dir, f); // a model's folder, one line; any other kept file with its size
      if (kept) out.push(kept);
      else if (e.isDirectory()) walk(f);
      else if (mediaKind(e.name)) {
        const ref = path.relative(project.dir, f).split(path.sep).join('/');
        let len = '';
        try {
          len = mediaKind(e.name) === 'image' ? '' : ` ${+probeReference(project.dir, ref).duration.toFixed(1)} s`;
        } catch {
          // not a file ffprobe reads: no length
        }
        const said = describedLine(descriptionOf(project, ref, all));
        out.push(`- ${ref} (${mediaKind(e.name)}${len}${written.has(ref) ? ', transcribed' : ''})${said ? `: ${said}` : ''}`);
      }
    }
  };
  walk(path.join(project.dir, 'media'));
  return out.join('\n');
}
