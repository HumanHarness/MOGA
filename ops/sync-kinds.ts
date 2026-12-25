// What of a project live sync carries, and how (docs/decisions/sync.md#kinds): every file a project keeps is named by
// one row, first match wins. A new kind of file is one more row; test/sync-kinds.test.ts walks projects and fails on a
// file no row names, so a feature cannot add files that silently never sync.
//   read   json   parsed; merged per property, arrays of objects with an id by id (core/sync-patch.ts)
//          tsx    a composition in MOGA 1.0's TSX: its tree, merged as json is (core/tsx-tree.ts, docs/decisions/tsx-format.md)
//          text   the whole file, the last change wins
//          bytes  content-addressed: replaced whole by hash, through the cloud save's chunks, never the socket
//          log    lines only added (history)
//   when   live   synced now; '#549' and the like: the issue that brings it; local: never leaves this computer

import { sourcePackageFile, PACKAGE_BYTES } from '../core/source-package-file.ts';
import { SOURCE_KINDS } from './sync-source-kinds.ts';
import type { ProjectSupport } from '../core/sync-patch.ts';
import { major, projectFormat } from '../core/format-version.ts';
import { BRANCH_FILE } from '../core/branch-file.ts';
import { ATOMIC_TEMP, HALF_COPY } from '../core/atomic-temp.ts';

export type SyncRead = 'json' | 'tsx' | 'text' | 'bytes' | 'log';
export type SyncWhen = 'live' | 'local' | `#${number}`;
export type SyncKind = { pattern: RegExp; read: SyncRead; when: SyncWhen; what: string; projectFiles?: true };

const PROJECT_SOURCES: SyncKind[] = [
  ...SOURCE_KINDS,
  { pattern: /^fonts\/fonts\.css$/, projectFiles: true, read: 'text', when: 'live', what: 'the project font sheet' },
  { pattern: /^fonts\/[^./][^/]*\.(ttf|otf|woff2?)$/i, projectFiles: true, read: 'bytes', when: 'live', what: 'project fonts' },
];

export const SYNC_KINDS: SyncKind[] = [
  // never: what this computer makes for itself
  {
    pattern: /(^|\/)(\.git|node_modules|\.build)(\/|$)|(^|\/)\.env(\.|\/|$)|(^|\/)\.DS_Store$|\.partial$|\.moga-tmp$/,
    read: 'bytes',
    when: 'local',
    what: 'caches and tools',
  },
  { pattern: ATOMIC_TEMP, read: 'bytes', when: 'local', what: 'a body a killed write left beside its file' },
  { pattern: HALF_COPY, read: 'bytes', when: 'local', what: 'media still being copied in, or left by a copy that was cut' },
  { pattern: /^out\//, read: 'bytes', when: 'local', what: 'renders and exports' },
  { pattern: /^\.moga\//, read: 'bytes', when: 'local', what: "what a chat ask's run wrote after its lease ended, kept aside on its home (live-fence.ts)" },
  { pattern: /^history\/lock(\/|$)/, read: 'bytes', when: 'local', what: "the project's lock" },
  { pattern: BRANCH_FILE, projectFiles: true, read: 'text', when: 'live', what: 'immutable branch records and source files' },
  { pattern: /^\.branches\//, read: 'bytes', when: 'local', what: 'other files in the branch store' },
  // the documents
  { pattern: /^moga\.json$/, read: 'json', when: 'live', what: 'the project' },
  { pattern: /^(compositions|assets)\/.+\.json$/, read: 'json', when: 'live', what: 'compositions and assets' },
  { pattern: /^compositions\/.+\.tsx$/, projectFiles: true, read: 'tsx', when: 'live', what: 'compositions in TSX (MOGA 1.0)' },
  { pattern: /^locales\/[^/]+\.json$/, read: 'json', when: 'live', what: 'translations' },
  { pattern: /^tokens\.json$/, read: 'json', when: 'live', what: "the project's own tokens" },
  { pattern: /^[^./][^/]*\.tokens\.json$/, projectFiles: true, read: 'json', when: 'live', what: 'named token files' },
  { pattern: /^components\/[^./][^/]*\.tsx$/, projectFiles: true, read: 'text', when: 'live', what: 'TSX components' },
  { pattern: /^presets\/[^./][^/]*\.layer\.tsx$/, projectFiles: true, read: 'text', when: 'live', what: 'layer presets' },
  // sourcePackageFile checks package names, paths and file types before these rows are consulted.
  { pattern: PACKAGE_BYTES, projectFiles: true, read: 'bytes', when: 'live', what: 'package pictures and fonts' },
  { pattern: /^packages\//, projectFiles: true, read: 'text', when: 'live', what: 'source package files' },
  ...PROJECT_SOURCES,
  { pattern: /^components\/[^/]+\/.+\.json$/, read: 'json', when: 'live', what: "a component's schema" },
  { pattern: /^components\/[^/]+\/./, read: 'text', when: 'live', what: "a component's source" },
  { pattern: /^(TASTE|README)\.md$/, read: 'text', when: 'live', what: 'the taste and the readme' },
  { pattern: /^(rules|lint|skills)\//, read: 'text', when: 'live', what: "the project's rules, code rules and skills" },
  // media and what is filed with it: the index per property, the bytes by hash
  { pattern: /^library\/waiting\.json$/, read: 'json', when: 'local', what: 'the agents waiting for feedback on this computer now (wait_feedback)' },
  { pattern: /^library\/media-later\.json$/, read: 'json', when: 'local', what: 'the media still to come to this copy (media-later.ts)' },
  { pattern: /^library\/.+\.json$|^descriptions\.json$/, read: 'json', when: 'live', what: 'the media index and the library filing' },
  { pattern: /^transcripts\/[^/]+\.json$/, read: 'text', when: 'live', what: 'what is said in media files, written whole by transcribe' },
  { pattern: /^library\//, read: 'bytes', when: 'live', what: "the library's pictures" },
  { pattern: /^(media|textures|documents|sites|golden)\//, read: 'bytes', when: 'live', what: 'media, documents, sites and golden frames' },
  { pattern: /^cover\.(jpg|jpeg|png|webp)$/, read: 'bytes', when: 'live', what: "the project's cover" },
  // the rest of the project's record: each copy keeps its own history, where another device's change is a synced
  // commit naming who made it and where (sync.md#devices)
  { pattern: /^history\//, read: 'log', when: 'local', what: 'the version history' },
  { pattern: /^chats\/[^/]+\.json$/, read: 'json', when: 'live', what: 'conversations (a turn sent whole when it ends)' },
  { pattern: /^chats\//, read: 'bytes', when: 'local', what: "an API conversation's context, kept where its turns ran" },
];

/** The row that names a file (relative to the project, with `/`), or null when none does. */
export function syncKind(rel: string): SyncKind | null {
  if (/[\\:\0]/.test(rel) || rel.split('/').some((p) => !p || p === '..' || p === '.')) return null;
  if (rel.startsWith('packages/') && !sourcePackageFile(rel)) return null;
  return SYNC_KINDS.find((k) => k.pattern.test(rel)) ?? null;
}

/** Files a copy must know before it can edit this project without losing data. */
export const needsProjectFiles = (rel: string) => syncKind(rel)?.projectFiles === true;

export function projectSource(rel: string) {
  const kind = syncKind(rel);
  return kind?.projectFiles === true && PROJECT_SOURCES.includes(kind);
}

/** Each newly carried source folder is recovered independently. Converting the bytes of
 * component files that older rooms already knew as text does not count as recovery. */
export const sourceGroup = (rel: string) => (!rel.startsWith('components/') && projectSource(rel) ? rel.split('/')[0] : undefined);

export function sourceGroups(paths: Iterable<string>) {
  const groups = new Set<string>();
  for (const file of paths) {
    const group = sourceGroup(file);
    if (group) groups.add(group);
  }
  return [...groups];
}

export const projectFont = (rel: string) => rel.startsWith('fonts/') && needsProjectFiles(rel);

/** A client may have remembered a file without being able to write it to disk. */
export function unsupported(rel: string, copy: ProjectSupport) {
  return (copy.projectFiles !== true && needsProjectFiles(rel)) || (copy.projectSources !== true && projectSource(rel));
}

/** The kinds newly carried by #1509. Compositions and branch records predate this change. */
export const projectDependency = (rel: string) =>
  !rel.startsWith('compositions/') && !rel.startsWith('.branches/') && needsProjectFiles(rel) && !projectSource(rel);

/** Whether live sync carries this file's content through the room now. */
export function syncedNow(rel: string): boolean {
  const k = syncKind(rel);
  return !!k && k.when === 'live' && (k.read === 'json' || k.read === 'tsx' || k.read === 'text');
}

/** Whether live sync carries this file as bytes: the room keeps where they are, the Hub's chunks the content. */
export function syncedBytes(rel: string): boolean {
  const k = syncKind(rel);
  return !!k && k.when === 'live' && k.read === 'bytes';
}

/** Folders worth entering. Files at the project root, including named token files, go through the table directly. */
export const LIVE_ROOTS = new Set([
  'compositions',
  'assets',
  'locales',
  'components',
  'presets',
  'packages',
  'fonts',
  'styles',
  'pages',
  'rules',
  'lint',
  'skills',
  'library',
  'transcripts',
  'media',
  'textures',
  'documents',
  'sites',
  'golden',
  'chats',
  '.branches',
]);

/** What a copy opened from a public link writes from its room: the owner's files, with this computer's mark that it is
 * a view of the link (`view` in moga.json, cloud-share.ts shareOpen) kept, so it stays read-only through every change. */
export function keepView<F extends Record<string, unknown>>(have: F, want: F): F {
  const view = (have['moga.json'] as { view?: unknown } | undefined)?.view;
  const room = want['moga.json'];
  if (!view || !room || typeof room !== 'object') return want;
  return { ...want, 'moga.json': { ...room, view } };
}

// A 0.3 copy keeps the room's shadow even for files it cannot put on disk. On restart it then
// tells the room to delete them. Refuse the whole batch, never just the apparently missing files.
export const UPGRADE = { t: 'error', error: 'Update MOGA to sync this project. This version cannot read all of its files.', code: 'upgrade' } as const;
/** What a room says to a person the project is not, or no longer, theirs (someone else's; removed from its
 * organization). Both refusals carry a code a copy words with the next step (#2051), and the English a copy from
 * before shows as it did. */
export const COPY_BUSY = { t: 'error', error: 'Another process is syncing this copy. Close it and reconnect.', code: 'busy' } as const;
export const ACCESS_ENDED = { t: 'error', error: 'this project is not yours', code: 'access' } as const;
export const requiresUpgrade = (files: Record<string, unknown>, copy: ProjectSupport) =>
  unread(projectFormat(files), copy) || (!(copy.projectFiles === true && copy.projectSources === true) && Object.keys(files).some((f) => unsupported(f, copy)));

/** Whether a project's format is newer than the copy reads (sync.md#formats). A copy from before the room asked says
 * none and reads every format there was then: it goes on syncing until its project is in a newer one. */
export const unread = (format: string, copy: ProjectSupport) => major(format) > major(typeof copy.reads === 'string' ? copy.reads : LAST_UNSAID);
const LAST_UNSAID = '2.0';

/** What a copy says it reads, as the room keeps it. */
export const supportOf = (m: ProjectSupport) => ({
  projectFiles: m.projectFiles === true,
  projectSources: m.projectSources === true,
  ...(typeof m.reads === 'string' ? { reads: m.reads } : {}),
});
