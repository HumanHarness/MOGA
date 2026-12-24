// What an agent may read of a project's sync (#2051): the same status the Studio's rail and cloud panel read
// (cloud_sync_status), said as one word with the files it names and the next step, and with nothing an agent need not
// see: no device or person names, no error text (only its code), no absolute paths (relative project paths only), no
// room or cloud project ids. It reads; every action it names stays the person's (live_sync, live_sync_reconnect,
// live_sync_restore, cloud_pull, cloud_save, sign-in), and nothing here sends a change again.
import type { syncStatus } from './cloud-sync.ts';
import { isErrorCode, type ErrorCode } from '../core/error-code.ts';

/** One word for where the project stands, in the order the Studio's rail says them (studio/features/cloud-panel.tsx):
 * local (never in the cloud), signed-out, conflict (two auto-sync saves met), deleted (its cloud project), elsewhere
 * (this process does not sync it: the app or `moga serve` does while it has it open), error, read-only, offline,
 * paused (offline long enough that it stopped asking: the person reconnects), joining, moving (media up or down),
 * full (the cloud space), held (a file here is not whole), locked (media of an end-to-end encrypted project waiting for
 * this device to hold its key: it goes by itself only once the person unlocks it, so it comes before what does),
 * unconfirmed (a change sent, its answer not heard yet), pending (saved here, not sent yet), synced (the room has every
 * change made here). */
export type SyncWord =
  | 'local'
  | 'signed-out'
  | 'conflict'
  | 'deleted'
  | 'elsewhere'
  | 'error'
  | 'read-only'
  | 'offline'
  | 'paused'
  | 'joining'
  | 'moving'
  | 'full'
  | 'held'
  | 'locked'
  | 'unconfirmed'
  | 'pending'
  | 'review'
  | 'synced';

export type SyncOverview = {
  state: SyncWord;
  review?: string[];
  signedIn: boolean;
  /** the project is in the cloud and its copies are kept one (live sync) */
  live: boolean;
  /** files saved here and not sent yet (not those under locked) */
  pending: string[];
  /** media files saved here that wait, unsent, for this device to hold the project's end-to-end encryption key */
  locked: string[];
  /** files of a change sent whose answer this copy has not heard: whether it landed is known once the room answers */
  unconfirmed: string[];
  /** files not sent because they are not whole here, and why (parse: it does not parse; empty: it was emptied) */
  held: { file: string; why: 'parse' | 'empty' }[];
  /** media files on their way: up from here, down to here */
  moving: { up: string[]; down: string[] };
  /** the file the cloud space had no room for */
  full?: string;
  /** what went wrong, as a code (core/error-code.ts), or other when it has none */
  error?: ErrorCode | 'other';
  /** values one device's edits replaced on another, kept to put back: how many, and whether this device's were */
  overwritten?: { n: number; mine: boolean };
  /** edits made here that had no place left: another device deleted or moved what they changed (the files they were made
   * in here copied aside under .moga/dropped/). An undo that did not take is not one of these (undoSkipped). */
  dropped?: number;
  /** the undos and redos that did not take because another device had changed those values since, the latest 20 since
   * this copy started: the file and where in it (a TSX element by its path of ids, `layer/bar`, or a JSON path). The
   * values they meant to bring back are versions in the history. Kept for the session, not cleared once read: the
   * Studio and any agent each read it, and none of them can tell whether the person has been told. */
  undoSkipped?: { file: string; at?: string }[];
  /** web version only: files only in this tab, since browser storage refused them */
  unsaved?: string[];
  /** what the person can do next, or that nothing is needed */
  next: string;
};

const NEXT: Record<SyncWord, string> = {
  local: 'Only on this device. The person can put it in the cloud (live_sync on: true) from the cloud panel.',
  'signed-out': 'Not signed in: the person signs in to MOGA (hub_sign_in) before anything syncs.',
  conflict: 'Two saves met. The person chooses: cloud_pull opens the cloud one beside this one, or cloud_save force keeps this one.',
  deleted: 'Its cloud project was deleted; the files here stay as a project of this device.',
  elsewhere: 'This process does not sync. The MOGA app or `moga serve` syncs the project while it has it open; edits to its files are sent from there.',
  error: 'Sync stopped. Keep working: changes stay here. Point the person to the cloud panel, which says what stopped it and what to do next.',
  'read-only': 'This device views the project and changes nothing until the plan allows another editing device.',
  offline: 'Offline. Keep working: changes stay here and are sent when it is back; an unconfirmed change is checked with the room first, never sent twice.',
  paused: 'Offline for a while, so it stopped asking. The person reconnects from the cloud panel (live_sync_reconnect).',
  joining: 'Getting the project from the room; it syncs both ways once in.',
  moving: 'Media on its way; nothing to do.',
  full: 'The cloud space is full: the file stays here until space is freed or the plan grows.',
  held: 'A file here is not whole, so it is not sent: write it whole again, or undo to the version before.',
  locked:
    'The project is end-to-end encrypted and this device has no key to it: its new media stays saved here, unsent, until the person unlocks this device with their recovery key (e2ee_unlock); then it goes by itself.',
  unconfirmed: 'Sent; waiting for the room to confirm. Nothing to do: it is never sent twice.',
  pending: 'Saved here; sent as soon as it can be. Nothing to do.',
  review:
    'The writer of some files could not be verified after an interrupted request. Review the local copies listed in review before restoring any edits. Move reviewed copies out of the folder and restart to dismiss this warning.',
  synced: 'The room has every change made here.',
};
/** Said after the next step when an undo or redo did not take (undoSkipped). */
const UNDO_SKIPPED_NEXT =
  ' Since this copy started, some undos or redos did not take (undoSkipped; the same list on every read until it restarts, not new each time): another device had changed those values since, and its values stay. Nothing was lost and nothing is waiting: the values they meant to bring back are in the version history, should the person want them.';
/** Said after the next step when edits had no place left (dropped). */
const DROPPED_NEXT =
  ' Some edits had no place left (another device deleted or moved what they changed): they stay in the version history, and the files they were made in here are copied under .moga/dropped/.';
/** The next step for an error the room said with a code. */
const ERROR_NEXT: Partial<Record<ErrorCode, string>> = {
  'sync/access_ended':
    'This person has no access to sync the project (never given it, removed from its organization, or someone else’s). Its files stay here: they keep working on this device, or ask the owner to add them. Once added back, it usually syncs again by itself within 10 minutes (up to about 20 when the Hub misses the membership change), or at once when the person presses Reconnect in the cloud panel (live_sync_reconnect); what changed here meanwhile then syncs.',
  'sync/copy_busy':
    'Another process syncs this copy, or did a moment ago. It asks again by itself, within two minutes at first, then at most every 10 minutes. Close the other process; live_sync_reconnect asks at once.',
  'sync/upgrade': 'This version of MOGA cannot read every file of the project: the person updates MOGA, and it syncs again.',
};

type CloudSyncStatus = ReturnType<typeof syncStatus>;
type On = Exclude<CloudSyncStatus['liveSync'], { state: 'off' }>;

function wordOf(s: CloudSyncStatus, l: On | null): SyncWord {
  if (!s.signedIn) return 'signed-out';
  if (!l) return s.last?.state === 'conflict' ? 'conflict' : 'local';
  if ('here' in l) return 'elsewhere';
  if (l.state === 'error') return 'error';
  if (l.read) return 'read-only';
  if (l.state === 'offline') return l.paused ? 'paused' : 'offline';
  if (l.uploading || Object.keys(l.incoming ?? {}).length || Object.keys(l.fetching ?? {}).length) return 'moving';
  if (l.state === 'connecting' || l.joining) return 'joining';
  if (l.full) return 'full';
  if (l.held?.length) return 'held';
  if (l.locked?.length) return 'locked';
  if (l.unconfirmed?.length) return 'unconfirmed';
  if (l.pending?.length) return 'pending';
  if (l.fenced?.some((entry) => entry.review?.length)) return 'review';
  return 'synced';
}

/** The status an agent reads, from cloud_sync_status's. */
export function syncOverview(s: CloudSyncStatus): SyncOverview {
  const ls = s.liveSync;
  const deleted = ls.state === 'off' && 'deleted' in ls && !!ls.deleted;
  const l = ls.state === 'off' ? null : ls;
  const state = deleted ? 'deleted' : wordOf(s, l);
  const error = l?.state === 'error' ? (isErrorCode(l.code) ? l.code : 'other') : undefined;
  const unsaved = s.local?.state === 'unsaved' ? (s.local.files ?? []) : undefined;
  const locked = l?.locked ?? [];
  const review = l?.fenced?.flatMap((entry) => entry.review?.map((file) => entry.dir + '/' + file) ?? []);
  return {
    state,
    ...(review?.length && { review }),
    signedIn: s.signedIn,
    live: !!l,
    pending: (l?.pending ?? []).filter((f) => !locked.includes(f)),
    locked,
    unconfirmed: l?.unconfirmed ?? [],
    held: (l?.held ?? []).map((file) => ({ file, why: l?.heldWhy?.[file] ?? 'parse' })),
    moving: { up: l?.uploading ? [l.uploading.file] : [], down: [...new Set([...Object.keys(l?.incoming ?? {}), ...Object.keys(l?.fetching ?? {})])] },
    ...(l?.full ? { full: l.full } : {}),
    ...(error ? { error } : {}),
    ...(l?.over ? { overwritten: { n: l.over.n, mine: l.over.mine } } : {}),
    ...(l?.dropped ? { dropped: l.dropped } : {}),
    ...(l?.undoSkipped?.length ? { undoSkipped: l.undoSkipped.map((u) => ({ file: u.file, ...(u.at !== undefined && { at: u.at }) })) } : {}),
    ...(unsaved?.length ? { unsaved } : {}),
    next:
      ((error && error !== 'other' && ERROR_NEXT[error]) || NEXT[state]) + (l?.dropped ? DROPPED_NEXT : '') + (l?.undoSkipped?.length ? UNDO_SKIPPED_NEXT : ''),
  };
}
