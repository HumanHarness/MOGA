import { tabComposition } from './history-list.ts';

/** Only a composition has a project title. Other TSX sources can have the same file name. */
export function tsxTabTitle(path: string, compositions: readonly { name: string; title?: string }[] = []) {
  const name = tabComposition({ kind: 'tsx', name: path });
  const title = name && compositions.find((c) => c.name === name)?.title;
  return title?.trim() || path.slice(path.lastIndexOf('/') + 1).replace(/\.tsx$/, '');
}
