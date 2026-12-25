// A project's cloud save and auto sync, as the Studio's rail, Settings › 账号's switch and 新建工程 in the cloud use them:
// saving, taking in another computer's save, syncing now, the switch, and what the last sync did with how the live
// copy stands; live sync turned on, reconnected and its overwritten values put back; one's cloud projects listed,
// opened, moved to another space and deleted. The inputs the operation registry and the Studio's Hono client share, and what each answers.
import type { Fenced } from './sync-ask.ts';
import type { ProjectEntry } from './project-info.ts';
import type { ErrorCode } from './error-code.ts';

export const cloudInputs = {
  cloud_save: {
    type: 'object',
    properties: {
      force: { type: 'boolean', default: false, description: "Save even though another computer's save came in since" },
      space: { type: 'string', description: 'The first save only: an organization of yours (org_…, hub_orgs) to keep it, instead of your own space' },
    },
  },
  cloud_pull: { type: 'object', properties: {} },
  cloud_sync_status: { type: 'object', properties: {} },
  set_cloud_sync: { type: 'object', properties: { auto: { type: 'boolean' } } },
  cloud_sync: { type: 'object', properties: {} },
  live_sync: {
    type: 'object',
    required: ['on'],
    properties: {
      on: { type: 'boolean' },
      room: { type: 'string', pattern: '^[A-Za-z0-9_-]{8,64}$', description: "Another copy's room to join; its project replaces this one's files" },
      fresh: {
        type: 'boolean',
        description: 'Make a new cloud project even when one of the same name exists (refused otherwise: join that one with room, or open it)',
      },
    },
  },
  live_sync_restore: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'One kept value, as live_sync_status lists it under kept' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Several kept values: those live_sync_status counts under over.ids' },
    },
  },
  live_sync_seen: { type: 'object', properties: {} },
  live_sync_reconnect: { type: 'object', properties: {} },
  cloud_projects: { type: 'object', properties: { space: { type: 'string', description: 'An organization (org_…), or all' } } },
  cloud_open: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', description: 'The cloud project (pj…)' },
      snapshot: { type: 'string' },
      name: { type: 'string', maxLength: 80 },
      later: {
        type: 'boolean',
        description:
          'Open it before its large media files are in, and bring them with fetch_media (one of your own too: until one is in, saving and live sync take it as the cloud has it, never as deleted)',
      },
    },
  },
  cloud_delete: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  cloud_move: {
    type: 'object',
    required: ['space'],
    properties: { space: { type: 'string' }, id: { type: 'string', description: "A cloud project's id (cloud_projects), instead of this project's" } },
  },
} as const;

/** ops/cloud.ts's SyncReport: what one sync did (test/cloud-rpc.types.ts keeps the copies here the same as ops/). */
export type SyncReport = {
  state: 'current' | 'saved' | 'pulled' | 'conflict' | 'error';
  at: string;
  snapshot?: string | null;
  /** conflict: the cloud's newer save, from another computer */
  theirs?: string;
  error?: string;
};
/** ops/cloud.ts's SaveResult. */
export type SaveResult = {
  project: string;
  snapshot: string;
  files: number;
  size: number;
  /** bytes sent this time (the rest was in the cloud already) */
  uploaded: number;
  used: number;
  quota: number | null;
  /** files linked from elsewhere on this computer, which no upload takes */
  outside: string[];
};
/** ops/cloud.ts's OpenResult: a project opened from the cloud. */
export type OpenResult = ProjectEntry & { cloud: string; snapshot: string; own: boolean; files: number; size: number; later?: number };
/** ops/live-link.ts's SyncState. */
export type SyncState = 'connecting' | 'live' | 'offline' | 'error';
/** ops/live-options.ts's SyncStatus: a live copy and its room. */
export type LiveSyncStatus = {
  room: string;
  /** offline for so long that it stopped asking the room: live_sync_reconnect starts it */
  paused?: boolean;
  state: SyncState;
  rev: number;
  joining?: true;
  /** this copy's edits with no place left: another device deleted or moved what they changed (files kept under .moga/dropped/) */
  dropped?: number;
  /** the latest undos and redos that did not take, since another device had changed those values since: the file, where
   * in it (a TSX element's path of ids, `layer/bar`, or a JSON path) and the room's revision; not counted in dropped */
  undoSkipped?: { file: string; at?: string; rev: number }[];
  /** files held on this copy, not sent until they are whole again: one that does not parse, or empty where it was not */
  held?: string[];
  heldWhy?: Record<string, 'parse' | 'empty'>;
  /** files written here, not sent yet */
  pending?: string[];
  /** files of the change sent with no answer from the room yet */
  unconfirmed?: string[];
  /** when the wait those two say began (ms): the same until nothing waits */
  since?: number;
  /** Interrupted ask files kept locally. Review names files with no proven writer. */
  fenced?: Fenced[];
  /** media changed here in an end-to-end encrypted project, waiting unsent for this device to hold its key */
  locked?: string[];
  uploading?: { file: string; done: number; total: number };
  incoming?: Record<string, { done: number; total: number; name?: string }>;
  fetching?: Record<string, { done: number; total: number }>;
  /** files a lazy copy left in the cloud, by size: brought when played or exported */
  away?: Record<string, number>;
  full?: string;
  error?: string;
  /** the room's refusal as a code (core/error-code.ts) */
  code?: ErrorCode;
  /** past the plan's limit: this copy only views the project and changes nothing, notes included */
  read?: string;
  /** values overwritten on reconnect: n of them, whose device names; mine: this device's values another copy overwrote */
  over?: { n: number; by: string[]; mine: boolean; ids?: string[] };
};
/** How a project's live sync stands (ops/live-sync.ts liveSyncStatus): off (deleted: when its cloud project was), its
 * room, or, in a process that does not sync, its room with a note saying who does. */
export type LiveState = LiveSyncStatus | { state: 'off'; deleted?: string } | (LiveSyncStatus & { here: false; note: string });
/** A project browser storage held at the last visit and no longer holds: its name, and its cloud project where it was
 * live-synced (signed in, it opens again from there). maybeOpen: cleared while this tab was open, and never read into
 * this tab, so another tab of this site may still have it open, which writes it back (this tab cannot know). */
export type LostProject = { name: string; room?: string; maybeOpen?: boolean };
/** What of a project in a browser tab is in the browser's storage (web/src/local-copy.ts, #2046). stored: all of it;
 * pending: writes are still in progress in this tab, since when (ms, the same until none is); unsaved: storage refused some writes (full), so they are only in this tab: files (this project's, relative to it) and
 * elsewhere (how many in other projects or the MOGA home); memory: the tab could not open browser storage at its start
 * (why: the error's name), and nothing it does is stored this visit. lost: projects the browser cleared since the last
 * visit or under the open tab. The desktop writes its files to disk as an operation runs, and says none of this. */
export type LocalCopy = {
  state: 'stored' | 'pending' | 'unsaved' | 'memory';
  since?: number;
  why?: string;
  files?: string[];
  elsewhere?: number;
  lost?: LostProject[];
};
/** What cloud_sync_status answers (ops/cloud-sync.ts syncStatus). local: in the web version only. */
export type CloudSyncStatus = {
  auto: boolean;
  liveSync: LiveState;
  signedIn: boolean;
  project: string | null;
  snapshot: string | null;
  last: SyncReport | null;
  syncing: boolean;
  local?: LocalCopy;
};
/** What cloud_pull answers: what it wrote, the cloud's opened beside this one, or nothing new. */
export type Pulled =
  | { updated: string[]; removed: string[]; snapshot: string }
  | { conflict: true; opened?: OpenResult; theirs: string }
  | { current: true; snapshot: string };

/** ops/cloud.ts's License: the licences a project goes public under. */
export type License = 'CC-BY-4.0' | 'CC-BY-NC-4.0' | 'CC0-1.0' | 'view-only';
/** ops/cloud.ts's CloudCard: a project on the Hub. */
export type CloudCard = {
  id: string;
  name: string;
  title: string;
  description: string;
  tags: string[];
  license: License | null;
  snapshot: string | null;
  size: number;
  files: number;
  opens: number;
  publisher?: { name: string; avatar?: string; official?: boolean };
  official?: boolean;
  published: string | null;
  cover?: string;
};
/** ops/cloud.ts's OwnCard: one of one's own cloud projects. */
export type OwnCard = CloudCard & { public: boolean; latest: string | null; latestSize: number; updated: string; created: string; space?: string };
/** What cloud_projects answers: one's cloud projects (dir: where one is on this computer) and the space they use. */
export type CloudProjects = { projects: (OwnCard & { dir?: string })[]; used: number; quota: number | null; max_projects?: number | null; counted?: number };
/** ops/project-link.ts's LinkState: how a folder stands with its cloud project. */
export type LinkState = 'local' | 'joining' | 'live' | 'viewing' | 'leaving' | 'left';

export type CloudResults = {
  cloud_save: SaveResult;
  cloud_pull: Pulled;
  cloud_sync_status: CloudSyncStatus;
  set_cloud_sync: { auto: boolean };
  cloud_sync: SyncReport | { state: 'signed-out' | 'busy' };
  live_sync: LiveSyncStatus | { state: 'off' } | { room: string; state: 'on' };
  live_sync_restore: { files: string[] };
  live_sync_seen: { link: LinkState };
  live_sync_reconnect: LiveState;
  cloud_projects: CloudProjects;
  cloud_open: OpenResult;
  cloud_delete: { id: string; deleted: boolean; snapshots: number };
  cloud_move: OwnCard;
};
