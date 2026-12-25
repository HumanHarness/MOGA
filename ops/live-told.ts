// What live sync tells the Studio of itself as it happens, over the project's event stream (ops/live-sync.ts heard):
// a media file on its way, and that the status changed in a way the rail or its panel words (#2815). The Studio asks for
// the status by itself only every 15 s, so a link that dropped would read as synced until then.
import path from 'node:path';
import { STATUS_FILE } from '../core/sync-told.ts';
import type { SyncStatus } from './live-options.ts';

type Tell = (dir: string, file: string) => void;
/** Told at most this often (ms), for each file and for each project's status. */
const EVERY = 1000;
/** When each media file was last said, by project and file. */
const files = new Map<string, number>();
/** Each project's status as last seen. */
const seen = new Map<string, string>();
/** When each project's status was last said, and the word owed for a change since. */
const said = new Map<string, { at: number; owed?: ReturnType<typeof setTimeout> }>();

/** What of a status the Studio words: how many wait, not which, and not how far a media file has got (told apart). */
const worded = (s: SyncStatus) =>
  JSON.stringify([
    s.state,
    s.code ?? s.error,
    s.joining,
    s.read,
    s.full,
    s.dropped,
    s.over?.n,
    ...[s.undoSkipped, s.held, s.locked, s.pending, s.unconfirmed, s.fenced].map((x) => x?.length ?? 0),
  ]);

/** Tells the Studio that a project's status changed: at once, then (a drag sends one change after another) at most once
 * in EVERY, always after the last change, so what the Studio last asked for is never older than what it was told. Also
 * for what a status says that live sync does not know: the browser's storage has the last change (web/src/serve.ts). */
export function statusMoved(folder: string, tell: Tell) {
  const dir = path.resolve(folder);
  const last = said.get(dir) ?? { at: -Infinity };
  said.set(dir, last);
  if (last.owed) return;
  const say = () => {
    last.owed = undefined;
    last.at = Date.now();
    tell(dir, STATUS_FILE);
  };
  const wait = last.at + EVERY - Date.now();
  if (wait <= 0) return say();
  last.owed = setTimeout(say, wait);
  (last.owed as { unref?: () => void }).unref?.();
}

/** Tells the Studio what a copy's new status changes on screen: its files on their way (here, or up to the Hub from here
 * or another device), and the status itself. */
export function tellStatus(folder: string, s: SyncStatus, tell: Tell) {
  const dir = path.resolve(folder);
  const now = Date.now();
  for (const file of [...Object.keys(s.incoming ?? {}), ...Object.keys(s.fetching ?? {}), ...(s.uploading ? [s.uploading.file] : [])]) {
    const key = `${dir}\0${file}`;
    if (now - (files.get(key) ?? 0) < EVERY) continue;
    files.set(key, now);
    tell(dir, file);
  }
  const words = worded(s);
  if (seen.get(dir) === words) return;
  seen.set(dir, words);
  statusMoved(dir, tell);
}
