// A project's cloud save and auto sync, as the Studio's rail, Settings › 账号's switch and 新建工程 in the cloud use them:
// saving, taking in another computer's save, syncing now, the switch, and what the last sync did with how the live
// copy stands. The inputs the operation registry and the Studio's Hono client share, and what each answers.
import type { ProjectEntry } from './project-info.ts';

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
  dropped?: number;
  uploading?: { file: string; done: number; total: number };
  incoming?: Record<string, { done: number; total: number; name?: string }>;
  fetching?: Record<string, { done: number; total: number }>;
  /** files a lazy copy left in the cloud, by size: brought when played or exported */
  away?: Record<string, number>;
  full?: string;
  error?: string;
  /** past the plan's limit: this copy only views the project and changes nothing, notes included */
  read?: string;
  /** values overwritten on reconnect: n of them, whose device names; mine: this device's values another copy overwrote */
  over?: { n: number; by: string[]; mine: boolean };
};
/** How a project's live sync stands (ops/live-sync.ts liveSyncStatus): off (deleted: when its cloud project was), its
 * room, or, in a process that does not sync, its room with a note saying who does. */
export type LiveState = LiveSyncStatus | { state: 'off'; deleted?: string } | (LiveSyncStatus & { here: false; note: string });
/** What cloud_sync_status answers (ops/cloud-sync.ts syncStatus). */
export type CloudSyncStatus = {
  auto: boolean;
  liveSync: LiveState;
  signedIn: boolean;
  project: string | null;
  snapshot: string | null;
  last: SyncReport | null;
  syncing: boolean;
};
/** What cloud_pull answers: what it wrote, the cloud's opened beside this one, or nothing new. */
export type Pulled =
  | { updated: string[]; removed: string[]; snapshot: string }
  | { conflict: true; opened?: OpenResult; theirs: string }
  | { current: true; snapshot: string };

export type CloudResults = {
  cloud_save: SaveResult;
  cloud_pull: Pulled;
  cloud_sync_status: CloudSyncStatus;
  set_cloud_sync: { auto: boolean };
  cloud_sync: SyncReport | { state: 'signed-out' | 'busy' };
};
