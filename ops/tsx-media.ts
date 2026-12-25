// The files a TSX composition names, checked to be there (issue #2672). TSX names a file by its path in the project
// (docs/decisions/tsx-format.md); the engine draws nothing where one is not found, so `lint` and the answer to an
// edit say which element names what, and the path to write when the project has the file under another name: its id
// (media:<id>, as a message or a note names it) or the place it was before it moved.
import fs from 'node:fs';
import path from 'node:path';
import type { Lint } from '../core/chat-rpc.ts';
import { RULES } from '../core/lint.ts';
import { known, MEDIA_REF, mediaTable, pathOf, tsxSrc } from './media-ids.ts';
import { mediaInCloud } from './media-away.ts';
import { mediaStateOf } from './media-state.ts';
import type { TsxFile } from './tsx-compile.ts';

type Finding = Lint['issues'][number];

/** Where the project has the file `name` was meant for, as TSX names it; undefined when it cannot be told. */
function meant(dir: string, name: string): string | undefined {
  const ref = MEDIA_REF.exec(name);
  const at = ref ? pathOf(dir, ref[1]!) : undefined;
  if (at) return tsxSrc(dir, at);
  if (ref) return undefined;
  const same = Object.values(mediaTable(dir)).filter((e) => path.basename(e.path) === path.basename(name) && fs.existsSync(path.resolve(dir, e.path)));
  return same.length === 1 ? tsxSrc(dir, same[0]!.path) : undefined;
}

/** Whether the file the table has at a path that is empty is found elsewhere in the project (moved by hand). */
function foundAgain(dir: string, at: string): boolean {
  const id = Object.entries(mediaTable(dir)).find(([, e]) => e.path === at)?.[0];
  return id !== undefined && pathOf(dir, id) !== at;
}

/** What is wrong with the files a composition names: one finding for each element that names one that is not there. */
export function mediaFindings(dir: string, files: TsxFile[] = []): Finding[] {
  return files.flatMap(({ element, attr, name }) => {
    // on the web, or written in the attribute itself
    if (!name || /^(https?|data|blob):/i.test(name)) return [];
    const ref = MEDIA_REF.test(name);
    const at = name.replace(/^\/(?=media\/)/, '');
    if (!ref && fs.existsSync(path.resolve(dir, at))) {
      known(dir, at);
      return [];
    }
    if (!ref && mediaStateOf(dir, at).phase !== 'missing') return [];
    // a video linked on a person's computer, asked about where no media is (the Hub): only that computer can say
    if (!ref && mediaInCloud(dir) && /^(\.\.\/|\/|[A-Za-z]:)/.test(at)) return [];
    // moved by hand: found where it is now, and the films that name it follow (ops/media-follow.ts)
    if (!ref && foundAgain(dir, at)) return [];
    const right = meant(dir, name);
    const rule = ref ? 'media/unknown' : 'media/missing';
    return [
      {
        rule,
        severity: RULES[rule].sev,
        element,
        param: attr,
        message: ref ? `${name} is an id: a composition names a file by its path, so nothing is drawn or heard` : `there is no file at ${name}`,
        fix: right ? `write ${attr}=${JSON.stringify(right)}` : 'Name a file by the path search kind media lists, or import_file it first.',
      },
    ];
  });
}
