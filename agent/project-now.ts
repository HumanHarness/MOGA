// What a message says of the project when the person is on no composition (DP8): how much it holds, and the
// compositions by name, so a first turn starts from what is there instead of looking for it. A new project holds only
// its main composition with nothing in it, and the agent is told so and to build there: with no word on it, a model
// looks at the frame, lists the files and searches before it answers "hello" (live, deepseek-v4.1-flash on the web
// version), or starts a second composition beside the one the person sees.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '../ops/project.ts';
import { MAIN_COMPOSITION } from '../ops/projects.ts';
import { mediaKind } from '../ops/references.ts';
import { compositionNames, tsxSource, tsxSummary } from '../ops/tsx-list.ts';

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

/** The main composition's document, while it has no element. */
function emptyMain(project: Project): { meta?: { title?: string } } | null {
  try {
    const d = project.get('compositions', MAIN_COMPOSITION.name) as { meta?: { title?: string }; elements?: unknown[]; scenes?: unknown[] };
    return d.elements?.length || d.scenes?.length ? null : d;
  } catch {
    return null;
  }
}

/** <project-now>: the project's compositions (name, length, size), how many assets and media files it has, and for an
 * empty one that there is nothing to read yet and where to start. */
export function projectNow(project: Project): string {
  const comps = compositionNames(project);
  const assets = project.list('assets').length;
  const media = mediaCount(project.dir);
  const head = `<project-now compositions="${comps.length}" assets="${assets}" media="${media}">`;
  // a new project: its main composition with nothing in it yet, where the agent builds, as the person sees it open
  const alone = comps.length === 1 && comps[0] === MAIN_COMPOSITION.name && !assets && !media;
  const tsx = alone ? tsxSource(project, MAIN_COMPOSITION.name) : null;
  if (tsx !== null && !tsxSummary(project, MAIN_COMPOSITION.name).elements) {
    const title = tsxSummary(project, MAIN_COMPOSITION.name).title;
    return `${head}
This project is new: its one composition is its main composition, named ${MAIN_COMPOSITION.name}${title !== MAIN_COMPOSITION.name ? ` (the person sees its title "${title}"; tools take the name ${MAIN_COMPOSITION.name})` : ''}, in compositions/${MAIN_COMPOSITION.name}.tsx. It is empty and this is all of it:
${tsx.trimEnd()}
${/background="transparent"/.test(tsx) ? 'Its background "transparent" paints nothing behind its elements (an MP4 shows black there): when it will be exported as an MP4, consider a ground (a colour token as its background). ' : ''}There is no asset, media file or frame either, so there is nothing to look at, list, search or read, ${MAIN_COMPOSITION.name} included: do not call get_composition, search or look before you build.
Answer a greeting or a question in words. To make something, ask what is open (ask_person) or build it in ${MAIN_COMPOSITION.name}: write it whole with put_composition { name: "${MAIN_COMPOSITION.name}", tsx } (skill:elements has the shape), with the length and size it needs. Do not call new_composition.
</project-now>`;
  }
  const main = alone && tsx === null ? emptyMain(project) : null;
  if (main)
    return `${head}
This project is new: its one composition is its main composition, named ${MAIN_COMPOSITION.name}${main.meta?.title ? ` (the person sees its title "${main.meta.title}"; tools take the name ${MAIN_COMPOSITION.name})` : ''}. It is empty and this is all of it: ${JSON.stringify(main)}. Its background "transparent" paints nothing behind its elements (an MP4 shows black there): when it will be exported as an MP4, consider a ground (replace /meta/background with a colour token). There is no asset, media file or frame either, so there is nothing to look at, list, search or read, ${MAIN_COMPOSITION.name} included: do not call get_composition, search or look before you build.
Answer a greeting or a question in words. To make something, ask what is open (ask_person) or build it in ${MAIN_COMPOSITION.name}: add its elements with patch_composition name ${MAIN_COMPOSITION.name} (path /elements/-; replace /meta/duration for another length, set_format for another size), or write it whole with put_composition name ${MAIN_COMPOSITION.name}. Do not call new_composition.
</project-now>`;
  if (!comps.length && !assets && !media)
    return `${head}
This project is new and empty: no composition, asset, media file or frame yet, so there is nothing to look at, list, search or read. Do not explore it.
Answer a greeting or a question in words. To make something, ask what is open (ask_person) or start it: new_composition, then add its elements with patch_composition.
</project-now>`;
  const lines = comps.slice(0, NAMED).map((name) => {
    if (tsxSource(project, name) !== null) {
      const t = tsxSummary(project, name);
      return `- ${name}${t.title !== name ? ` "${t.title}"` : ''}${t.duration ? ` ${t.duration}s` : ''}${t.width ? ` ${t.width}x${t.height}` : ''} (compositions/${name}.tsx)`;
    }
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
