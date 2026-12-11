// A project folder's link to the cloud (docs/decisions/sync.md#project-link), one state machine per folder, checked
// against its table:
//
//   local ──turn on──▶ joining ──in its room──▶ live ──delete it here──▶ leaving ──the Hub deleted it──▶ local
//     ▲                  │ failed                 │                         │ refused, or cut off: live again
//     ├──────────────────┘                        │ its room said deleted
//     ├──── the person saw it ◀── left ◀──────────┘ (or a link's room, viewing)
//     └──── copied as its own ◀── viewing
//
// local, live and viewing are what the folder's files already say (live-sync.ts roomOf: a room joined, its cloud
// project, a public link it was opened from). leaving and left are kept here, in the MOGA home, so a restart in the
// middle of either still knows: a folder whose cloud project was deleted joins no room again and says so once, and
// one cut off while deleting goes back to live (deleting again carries the Hub's deletion on).
import fs from 'node:fs';
import path from 'node:path';
import { machine, type Table } from '../core/machine.ts';
import { home, idOf, onMoved } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

export type LinkState = 'local' | 'joining' | 'live' | 'viewing' | 'leaving' | 'left';
/** Where a folder's link may go from each state: the drawing at the top as a table. */
export const PROJECT_LINK: Table<LinkState> = {
  local: ['joining'],
  // in its room; the save or the join failed
  joining: ['live', 'local'],
  // deleting it from here; its room said it was deleted (here, on another computer)
  live: ['leaving', 'left'],
  // copied as a project of its own; the link's project was deleted
  viewing: ['local', 'left'],
  // the Hub deleted it; the Hub refused, or this was cut off
  leaving: ['local', 'live'],
  // the person saw it; turned on again, as a new cloud project
  left: ['local', 'joining'],
};
const linkMachine = machine('project link', PROJECT_LINK);

/** What a folder keeps while it is leaving or left: its room then, and since when. */
export type Kept = { state: 'leaving' | 'left'; room: string; at: string };
/** A folder left leaving this long ago is no deletion still under way: it was cut off. */
export const LEAVING_STALE_MS = 10 * 60_000;

const file = () => path.join(home(), 'sync', 'links.json');
function kept(): Record<string, Kept> {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, Kept>;
  } catch {
    return {};
  }
}
function save(k: Record<string, Kept>) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  writeFileAtomic(file(), JSON.stringify(k, null, 2) + '\n');
}
// a folder moved keeps its link
onMoved.add((from, to) => {
  const k = kept();
  if (!k[idOf(from)]) return;
  k[idOf(to)] = k[idOf(from)]!;
  delete k[idOf(from)];
  save(k);
});

/** What the folder keeps (leaving or left), if anything. */
export const keptLink = (dir: string): Kept | undefined => kept()[idOf(dir)];

/** A folder's link: what it keeps, else what its files say (room: the room they name; view: it was opened from a
 * public link). A leaving cut off long ago is live again. */
export function linkOf(dir: string, room: string | null, view: boolean): LinkState {
  const k = keptLink(dir);
  if (k?.state === 'leaving' && Date.now() - Date.parse(k.at) > LEAVING_STALE_MS) return moveLink(dir, 'leaving', 'live');
  if (k) return k.state;
  return !room ? 'local' : view ? 'viewing' : 'live';
}

/** Moves a folder's link (a move PROJECT_LINK does not have throws) and keeps what leaving and left need. */
export function moveLink(dir: string, from: LinkState, to: LinkState, room?: string): LinkState {
  linkMachine.move(from, to, idOf(dir));
  const k = kept();
  const id = idOf(dir);
  if (to === 'leaving' || to === 'left') k[id] = { state: to, room: room ?? k[id]?.room ?? '', at: new Date().toISOString() };
  else if (!k[id]) return to;
  else delete k[id];
  save(k);
  return to;
}

/** Cloud projects a failed turn-on made and could not delete yet (offline): deleted when the Hub answers, so a join
 * that failed leaves nothing in the cloud (no space taken, nothing in the list). */
const unmadeFile = () => path.join(home(), 'sync', 'unmade.json');
export function unmade(): string[] {
  try {
    return JSON.parse(fs.readFileSync(unmadeFile(), 'utf8')) as string[];
  } catch {
    return [];
  }
}
export function markUnmade(id: string, on: boolean) {
  const was = unmade();
  const now = on ? [...new Set([...was, id])] : was.filter((x) => x !== id);
  if (now.length === was.length && now.every((x, i) => x === was[i])) return;
  fs.mkdirSync(path.dirname(unmadeFile()), { recursive: true });
  writeFileAtomic(unmadeFile(), JSON.stringify(now) + '\n');
}
