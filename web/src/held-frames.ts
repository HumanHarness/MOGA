// What this tab knows of the frames in browser storage (site-frames.ts): the projects it holds, the frames it reads or
// is writing, and what stands for a frame in memory.
import { vol } from './node/fs.ts';
import { forget, lastRead } from './node/handles.ts';
import { listProjects } from '../../ops/projects.ts';
import type { FrameUse } from './site-frames.ts';

/** `root`: the storage folder's path in memory; `held`: a project's files are read into memory; `busy`: a file is
 * being written, or waits to be. */
export function heldFrames(root: string, held: (abs: string) => boolean, busy: (abs: string) => boolean): FrameUse {
  const at = (path: string) => `${root}/${path}`;
  let opened: Map<string, string> | undefined;
  return {
    // one read into this tab counts as opened after all that are not
    openedAt: (project) => {
      opened ??= new Map(listProjects().map((p) => [p.dir, p.openedAt]));
      return (held(at(project)) ? 'open ' : '') + (opened.get(at(project)) ?? '');
    },
    readAt: (path) => lastRead(at(path)),
    busy: (path) => busy(at(path)),
    discard: (path) => {
      forget(at(path));
      vol.rmSync(at(path), { force: true });
    },
  };
}
