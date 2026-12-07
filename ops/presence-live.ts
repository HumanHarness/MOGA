// Presence across devices (docs/decisions/studio.md#presence): a live-synced project's copy tells the other copies who
// is on it on this computer, and hears who is on theirs. Lists travel through the room as transient messages (hub/room.ts
// passes them on and keeps none): this copy's whole list when it changes (once a second at most), again every BEAT_MS
// while anyone is here, and as it (re)joins (fresh: the others answer with theirs). A list from a copy not known yet is
// answered with this one's too. Leaving live (offline, stopped) drops the other devices' participants; the room tells
// the others an empty list for this copy as its socket closes. Model: formal/presence/Remote.tla.
import path from 'node:path';
import type { RoomPresence } from '../core/sync-patch.ts';
import type { SyncState } from './live-link.ts';
import { BEAT_MS, dropRemote, heardRemote, localParticipants, presenceEvents, type Participant } from './presence.ts';

/** The least time between two lists told (ms). */
const SAY_MS = 1000;

const roomOf = (p: Participant): RoomPresence => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  ...(p.client ? { client: p.client } : {}),
  ...(p.chat ? { chat: p.chat } : {}),
  state: p.state,
  ...(p.where ? { where: p.where } : {}),
});

export type PresenceLink = {
  /** Another copy's list, as the room passed it on. */
  heard(by: string, list: RoomPresence[], device: string | undefined, fresh: boolean): void;
  /** The copy's link to the room changed. */
  state(s: SyncState): void;
  stop(): void;
};

/** Ties a project's presence to its live copy: say sends a list to the room. */
export function presenceLink(dir: string, say: (list: RoomPresence[], fresh: boolean) => void): PresenceLink {
  const key = path.resolve(dir);
  let live = false;
  let said = '';
  let at = 0;
  let later: ReturnType<typeof setTimeout> | null = null;
  const local = () => localParticipants(key).map(roomOf);
  const send = (fresh = false) => {
    if (later) clearTimeout(later);
    later = null;
    if (!live) return;
    const list = local();
    said = JSON.stringify(list);
    at = Date.now();
    say(list, fresh);
  };
  /** What changed here, told once SAY_MS passed since the last list. */
  const changed = (d: string) => {
    if (d !== key || !live || later || JSON.stringify(local()) === said) return;
    later = setTimeout(() => send(), Math.max(0, at + SAY_MS - Date.now()));
  };
  presenceEvents.on('presence', changed);
  const beat = setInterval(() => live && said !== '[]' && send(), BEAT_MS);
  (beat as { unref?: () => void }).unref?.();
  return {
    heard(by, list, device, fresh) {
      if (heardRemote(key, by, list, device) || fresh) send();
    },
    state(s) {
      const now = s === 'live';
      if (now === live) return;
      live = now;
      if (now) send(true);
      else dropRemote(key);
    },
    stop() {
      live = false;
      if (later) clearTimeout(later);
      clearInterval(beat);
      presenceEvents.off('presence', changed);
      dropRemote(key);
    },
  };
}
