// What live sync's copy (ops/live-copy.ts) is given and what it tells: its socket, options and status.
import type { Bytes, Change as Patch, Device, Files, Lease, Origin, ProjectSupport, RoomPresence } from '../core/sync-patch.ts';
import type { Fenced } from '../core/sync-ask.ts';
import type { Commit } from '../core/history.ts';
import type { ErrorCode } from '../core/error-code.ts';
import type { UndoState } from './live-undo.ts';
import type { KeptInfo } from './live-over.ts';
import type { UndoSkip } from './live-dropped.ts';
import type { Stamps } from './live-stamps.ts';
import type { ManifestFile } from './cloud.ts';
import type { Flight, SyncState } from './live-link.ts';

export type { SyncState };

/** A chat ask's run here: its conversation, the message it runs under there (the ask's id, or `<id>-r<n>` for a run a
 * person confirmed), and when it started (ISO): commits of that message's turns are the run's, any other is not. */
export type Run = { chat: string; message: string; since: string; historyHead?: string | null };
/** After a crash a scan may have picked up an interrupted tool's writes under another author. */
export type Attribution = Run & { recovery?: Commit[] };
/** The person's edits to files a run also changed (live-fence.ts personsEdits): those written back over the room's
 * version (edits), and, for a file where the person set a whole value (a text or media file, a list without ids) that
 * already held the run's edit, where the person's version of it is (whole: an absolute path), kept aside instead. */
export type Persons = { edits: Map<string, Patch[]>; whole: Map<string, string>; missing?: Set<string> };

/** What a socket must do for live sync: the browser's WebSocket and Node's are both this. */
export type Socket = {
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
};

/** joining: this copy has nothing of the project yet (a new device), so it shows 同步中 and takes no edits until the
 * room's project arrives. */
/** dropped: how many of this copy's changes had no place left since it started (an element or file another copy
 * deleted or renamed meanwhile); aside: the files they were made in, copied as they were here into dir (under .moga/,
 * not synced) before the room's project was written over them; undoSkipped: the latest undos and redos the room skipped
 * since another copy had written those values since, by file and place, counted apart from dropped (ops/live-dropped.ts). */
/** uploading: this copy's file on its way to the Hub; incoming: other copies' (by file, with the device's name);
 * fetching: files this copy is getting, with how far (total 0 until the first chunk is in); full: set when the Hub refused an upload for want of space (sync.md#media-states). */
export type SyncStatus = {
  room: string;
  /** offline for so long that it stopped asking the room (ops/live-sync.ts LINK_GIVE_UP_MS): live_sync_reconnect starts it */
  paused?: boolean;
  state: SyncState;
  rev: number;
  joining?: true;
  dropped?: number;
  aside?: { rev: number; dir: string; files: string[] }[];
  undoSkipped?: UndoSkip[];
  /** files held on this copy, not sent and not written over until they are whole again (tsx-format.md#recommend,
   * #2046): a TSX or JSON file that does not parse, or one left empty where it was not (a full disk, a power cut) */
  held?: string[];
  /** why each held file is held: parse (it does not parse) or empty */
  heldWhy?: Record<string, 'parse' | 'empty'>;
  /** files written here since the room last agreed, not sent yet (live-report.ts): offline, a reader's, held by a turn */
  pending?: string[];
  /** files of the change sent that the room has not answered yet, or on its way when the socket dropped: the next
   * hello's answer says whether it landed, and it is never sent again blindly */
  unconfirmed?: string[];
  /** when the wait those two say began (ms): the same until nothing waits */
  since?: number;
  uploading?: { file: string; done: number; total: number };
  incoming?: Record<string, { done: number; total: number; name?: string }>;
  fetching?: Record<string, { done: number; total: number }>;
  /** files a lazy copy left in the cloud, by size: brought when played or exported */
  away?: Record<string, number>;
  full?: string;
  /** media changed here in an end-to-end encrypted project that wait, unsent, for this device to hold its key (e2ee_unlock) */
  locked?: string[];
  error?: string;
  /** the room's refusal as a code the Studio words with a next step (core/error-code.ts); error keeps its English */
  code?: ErrorCode;
  /** past the plan's limit: this copy only views the project and changes nothing, notes included (readOnly) */
  read?: string;
  /** the room runs chat asks without leases (a Hub from before): a home that crashes mid-turn may run one again */
  asks?: 'unleased';
  /** what a chat ask's run wrote here after its lease ended: kept aside in dir (under .moga/, not synced), not sent */
  fenced?: Fenced[];
  /** values overwritten (sync.md#offline): n of them, whose device names; mine: this device's values another copy
   * overwrote (else this copy's edits overwrote another's newer ones). Either may be put back (overBack). ids: the
   * room's kept values these are, which live_sync_restore with no id puts back (a value said but not kept has none). */
  over?: { n: number; by: string[]; mine: boolean; ids?: string[] };
  /** the values the room replaced whole and keeps to put back (sync.md#offline), by id: live_sync_restore { id } */
  kept?: KeptInfo[];
};

/** How a copy moves a file's bytes (sync.md#media): up to the Hub's chunks before the change that points at them is
 * sent, down from them once the room says a file is new. */
export type MediaMover = {
  upload(abs: string, rel: string, f: ManifestFile, progress: (done: number, total: number) => void): Promise<void>;
  /** Brings the file's bytes into `into`, a new file beside its place (its folder made) that the copy renames over it (sync.md#large):
   * a chunk at a time, each checked and the whole checked, never held whole in memory; on a failure nothing is left at
   * `into`. 'here': the file at rel already holds them (a copy started again), and nothing is written. halted: the copy
   * stopped while this fetch waited its turn (a fetch not started then is not started). */
  fetch(rel: string, f: ManifestFile, into: string, progress?: (done: number) => void, halted?: () => boolean): Promise<'fetched' | 'here'>;
  /** Fetches a file only when asked (bring): the browser, whose storage is small, gets a file when it plays or
   * exports it, and meanwhile leaves it in the cloud. */
  lazy?: boolean;
  /** A file added here waits for the project's key (live-sealed.ts KeyWait): said on its media entry, so every other
   * copy shows why it is not there yet. */
  held?(rel: string): Promise<void>;
  /** A file went with bytes the room names already, so no upload: what its media entry said of why it was not in the
   * cloud (held for the key, the space full), which an upload clears, goes too. */
  named?(rel: string): Promise<void>;
};
/** What the room and this copy last agreed on; fetching: files whose bytes were still on their way here, and
 * fetchingOver what each was on disk when its fetch began (live-sealed.ts FetchStamps); base: the documents as this
 * copy started, while its first upload is not in the room yet. */
export type Agreed = ProjectSupport & {
  undo?: UndoState;
  recover?: string[];
  rev: number;
  files: Files;
  fetching?: Record<string, Bytes>;
  fetchingOver?: Record<string, string>;
  base?: Files;
};
/** Who this copy is to its room, kept where it outlives the process (sync.md#reconnect): its id, the last number it gave
 * a change, and the change on its way (`unsure`) when it was sent. A copy that starts again with it says hello as the
 * same copy, so the room's answer says whether that change landed, as after a dropped socket. ran: the chat asks this
 * device ran to their end as their home (the last RAN_KEPT, live-keep.ts), never run again after a restart. */
export type CopyRecord = {
  id: string;
  seq: number;
  unsure?: Flight;
  ran?: string[];
  active?: Run & Lease & { filesAtEnd?: string[] };
};

export type LiveSyncOptions = {
  token: () => string | undefined;
  /** A public link's token: this copy follows the room as a viewer (hub/shares.ts), sending nothing. */ share?: string;
  /** Aborted as soon as this socket is detached, even before a close handshake completes. */
  connect: (lifetime: AbortSignal) => Socket;
  /** Runs fn while no other operation changes the project (history.exclusiveDir); tests run it at once. */
  lock?: <T>(fn: () => T, reads?: boolean) => Promise<T>;
  /** Where the change about to be sent came from (this device, the commits it carries); asked inside the lock, once
   * per message sent. files: the change's files when it carries only some of what changed here (an ask's run and the
   * person's own edits go apart): only the commits that touched them. */
  origin?: (files?: string[]) => Origin | undefined;
  /** While a chat ask from another device runs here: which of these changed files a person (or another conversation)
   * changed with an operation of their own and the run did not touch since (history says whose each file's last
   * change is). They go to the room as theirs, outside the run's lease, and stay when the run's result is set aside
   * (sync.md#chats); anything else that changed meanwhile is the run's. */
  theirs?: (run: Attribution, files: string[]) => Set<string>;
  /** While a chat ask's run is set aside here: for each of these files, the changes a person (or another conversation)
   * made to it since the run started, oldest first, written back over the room's version so their edit stays where
   * the run also changed the file, and the person's whole versions to keep aside where a whole value they set held the
   * run's edit (live-fence.ts). */
  persons?: (run: Attribution, files: string[]) => Persons;
  /** Records another copy's change in this project's history, inside the lock: `from` is where it came from, absent
   * for the room's own project taken in whole. */
  commit?: (from: Origin | undefined, superseded?: Commit['superseded']) => void;
  /** What the room and this copy last agreed on, from before a restart. */
  agreed?: Agreed | null;
  /** This copy as it was before a restart (keep): its id, last number and the change it had on its way. */
  copy?: CopyRecord | null;
  /** Keeps who this copy is where it outlives the process, resolving once it is there to stay: before each change goes
   * out, and once that change's fate is known. Absent: a new id each start (a browser tab, whose storage another tab of
   * the same browser shares, so it may not claim one id). A failed save stops the send until reconnect. */
  keep?: (c: CopyRecord) => Promise<void>;
  /** Told what the room and this copy agree on now, to keep it. */
  onAgreed?: (a: Agreed) => void;
  /** Told after this copy wrote what the room sent (the Studio shows it). */
  onRemote?: (files: string[]) => void;
  /** Told whenever the state changes. */
  onState?: (s: SyncStatus) => void;
  /** How long a write waits for the ones that come with it before they are sent together (ms). */
  gather?: number;
  /** How long after the room turned this copy away for access it first asks again (ms; REJOIN_MS in live-rejoin.ts). */
  recheck?: number;
  /** How long to wait for the room's answer to a change before saying hello again (ms; ANSWER_MS in live-answer.ts). */
  answerMs?: number;
  /** Media: without it this copy carries documents only (its media files stay as they are). */
  media?: MediaMover;
  /** The stamps of the files `carries` takes, from the one watch of an open project (ops/project-watch.ts); without it
   * the copy looks at its files itself. */
  stamps?: (carries: (rel: string) => boolean) => Stamps;
  /** Files not to send yet, though changed: a conversation while a turn runs in it, sent whole once the turn ends; one
   * written outside MOGA that has not settled or is not recorded yet (ops/project-watch.ts). */
  holds?: (rel: string) => boolean;
  /** This device, said on joining: the room sends it the asks to the chats whose home it is. */
  device?: Device;
  /** What this device's hardware or browser looks like, hashed (ops/device.ts fingerprint): said on joining, so the room
   * tells two machines sharing one sign-in apart (hub/room.ts seat). */
  fp?: string;
  /** Runs an ask here, this device being its chat's home: resolves once the turn ended. id: the ask's, which the
   * conversation keeps as the person's message's id (a conversation that has it already does not run it again). */
  run?: (chat: string, input: Record<string, unknown>, id?: string) => Promise<void>;
  /** Stops the turn running here in a chat, another copy having asked. */
  stop?: (chat: string) => void;
  /** A chat's shown state changed here without its file changing: an ask came or ended, or the home device's turn grew. */
  onChat?: (chat: string) => void;
  /** Another copy told who is on the project on its device (presence): fresh, it just joined. */
  onPresence?: (by: string, list: RoomPresence[], device: string | undefined, fresh: boolean) => void;
};
