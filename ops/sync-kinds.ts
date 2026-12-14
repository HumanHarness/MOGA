// What of a project live sync carries, and how (docs/decisions/sync.md#kinds): every file a project keeps is named by
// one row, first match wins. A new kind of file is one more row; test/sync-kinds.test.ts walks projects and fails on a
// file no row names, so a feature cannot add files that silently never sync.
//   read   json   parsed; merged per property, arrays of objects with an id by id (core/sync-patch.ts)
//          tsx    a composition in MOGA 1.0's TSX: its tree, merged as json is (core/tsx-tree.ts, docs/decisions/tsx-format.md)
//          text   the whole file, the last change wins
//          bytes  content-addressed: replaced whole by hash, through the cloud save's chunks, never the socket
//          log    lines only added (history)
//   when   live   synced now; '#549' and the like: the issue that brings it; local: never leaves this computer

import { BRANCH_FILE } from '../core/branch-file.ts';

export type SyncRead = 'json' | 'tsx' | 'text' | 'bytes' | 'log';
export type SyncWhen = 'live' | 'local' | `#${number}`;
export type SyncKind = { pattern: RegExp; read: SyncRead; when: SyncWhen; what: string };

export const SYNC_KINDS: SyncKind[] = [
  // never: what this computer makes for itself
  { pattern: /(^|\/)(\.git|node_modules|\.build)(\/|$)|(^|\/)\.DS_Store$|\.partial$|\.moga-tmp$/, read: 'bytes', when: 'local', what: 'caches and tools' },
  { pattern: /^out\//, read: 'bytes', when: 'local', what: 'renders and exports' },
  { pattern: /^history\/lock(\/|$)/, read: 'bytes', when: 'local', what: "the project's lock" },
  { pattern: BRANCH_FILE, read: 'text', when: 'live', what: 'immutable branch records and source files' },
  { pattern: /^\.branches\//, read: 'bytes', when: 'local', what: 'other files in the branch store' },
  // the documents
  { pattern: /^moga\.json$/, read: 'json', when: 'live', what: 'the project' },
  { pattern: /^(compositions|assets)\/.+\.json$/, read: 'json', when: 'live', what: 'compositions and assets' },
  { pattern: /^compositions\/.+\.tsx$/, read: 'tsx', when: 'live', what: 'compositions in TSX (MOGA 1.0)' },
  { pattern: /^locales\/[^/]+\.json$/, read: 'json', when: 'live', what: 'translations' },
  { pattern: /^[^/]+\.tokens\.json$|^tokens\.json$/, read: 'json', when: 'live', what: "the project's own tokens" },
  { pattern: /^components\/[^/]+\/.+\.json$/, read: 'json', when: 'live', what: "a component's schema" },
  { pattern: /^components\/[^/]+\/./, read: 'text', when: 'live', what: "a component's source" },
  { pattern: /^(TASTE|README)\.md$/, read: 'text', when: 'live', what: 'the taste and the readme' },
  { pattern: /^(rules|lint|skills)\//, read: 'text', when: 'live', what: "the project's rules, code rules and skills" },
  // media and what is filed with it: the index per property, the bytes by hash
  { pattern: /^library\/waiting\.json$/, read: 'json', when: 'local', what: 'the agents waiting for feedback on this computer now (wait_feedback)' },
  { pattern: /^library\/media-later\.json$/, read: 'json', when: 'local', what: 'the media still to come to this copy (media-later.ts)' },
  { pattern: /^library\/.+\.json$|^descriptions\.json$/, read: 'json', when: 'live', what: 'the media index and the library filing' },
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
  return SYNC_KINDS.find((k) => k.pattern.test(rel)) ?? null;
}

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

/** Where the files live sync carries now can be: walked to list a project's synced files. */
export const LIVE_ROOTS = [
  'moga.json',
  'tokens.json',
  'TASTE.md',
  'README.md',
  'compositions',
  'assets',
  'locales',
  'components',
  'rules',
  'lint',
  'skills',
  'library',
  'descriptions.json',
  'media',
  'textures',
  'documents',
  'sites',
  'golden',
  'cover.jpg',
  'cover.jpeg',
  'cover.png',
  'cover.webp',
  'chats',
  '.branches',
];

/** What a copy opened from a public link writes from its room: the owner's files, with this computer's mark that it is
 * a view of the link (`view` in moga.json, cloud-share.ts shareOpen) kept, so it stays read-only through every change. */
export function keepView<F extends Record<string, unknown>>(have: F, want: F): F {
  const view = (have['moga.json'] as { view?: unknown } | undefined)?.view;
  const room = want['moga.json'];
  if (!view || !room || typeof room !== 'object') return want;
  return { ...want, 'moga.json': { ...room, view } };
}
