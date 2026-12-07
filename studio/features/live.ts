// The Studio follows what agents do outside it. The server's event stream says when a project file changes (an agent
// editing through the CLI or MCP, or one in this window's conversation) and when an agent points the Studio at
// something with the show_in_studio operation; the Studio redraws, or goes there. It also tells how a download for the
// project is going (a package imported from the online library), which the card being imported shows.
import { effect } from 'nsh';
import { base, op, working, type Chat } from '../api';
import { here, perScope } from '../scope';
import { asset, chat, composition, follow, openTab, refresh, revision, tabs, timeline } from '../store';
import { dropMissing } from './drop-gone';
import { pickLayer, seek } from './feedback';
import { startGuide } from './guide';
import { loadPending } from './review';
import { reloadTokens } from './choices';
import { downloadHeard, type DownloadState } from './imports';
import { mediaDownloadHeard, mediaHeard } from './media-state';
import { cloudStatusNow } from './cloud-sync';
import { joinPresence, presence, type Participant } from './presence';
import { heardBake, type BakeProgress } from './bake-status';

type Show = { composition?: string; asset?: string; t?: number; element?: string; guide?: string; task?: string; auto?: boolean; at: string };

const kept = perScope(() => ({ wait: undefined as ReturnType<typeof setTimeout> | undefined, seen: '', pruned: Promise.resolve() }));
/** What is on the stage changed: draw it again. */
function redraw(f: string) {
  if (
    (composition() && f === `compositions/${composition()}.json`) ||
    (asset() && f.startsWith('assets/')) ||
    f.startsWith('tokens') ||
    f.startsWith('components/')
  )
    revision.update((n) => n + 1);
}
function changed(file: string) {
  const w = here();
  const f = file.replace(/\\/g, '/');
  // a composition or an asset an agent deleted closes its tabs and pins first (drop-gone.ts), so the stage is never
  // asked to draw what is gone
  if (f.startsWith('compositions/') || f.startsWith('assets/')) kept().pruned = dropMissing().then(() => w.run(() => redraw(f)));
  else redraw(f);
  // a token made, set or deleted: the tokens panel, the presets and the tuned values read them again
  if (f.startsWith('tokens') || f === 'moga.json') reloadTokens();
  // the first film made in a project with nothing open (an agent started from the start screen) comes up on its own
  const made = /^compositions\/([^/]+)\.json$/.exec(f);
  if (made && !tabs().length) openTab({ kind: 'composition', name: made[1]! });
  // the open conversation, a message or reply from another device in it
  const talk = /^chats\/([^/]+)\.json$/.exec(f);
  if (talk) return void chatChanged(talk[1]!);
  // a media file on its way (live sync): how far it has got, or in
  if (f.startsWith('media/') && !f.endsWith('.json')) {
    cloudStatusNow();
    return void mediaHeard(f).then((now) => now && w.run(() => void Promise.all([refresh(), loadPending()])));
  }
  clearTimeout(kept().wait);
  // and what agents changed waits for a look in the stack over the preview
  const pruned = kept().pruned;
  kept().wait = setTimeout(() => void pruned.then(() => w.run(() => Promise.all([refresh(), loadPending()]))), 150);
}
/** The open chat's file changed outside this window (another device's message or reply, live sync): read it again,
 * following a turn that is going there. A turn this window is following or sending already reads it. */
async function chatChanged(id: string) {
  const w = here();
  const open = chat();
  if (open?.id !== id || working(open)) return;
  const c = await op<Chat>('get_chat', { id }, w);
  if (chat.of(w)()?.id !== id) return;
  w.run(() => {
    chat.set(c);
    if (working(c)) follow(id);
  });
}
async function show(s: Show) {
  // the stream may tell one show twice (the file is written once, watched twice)
  if (s.at === kept().seen) return;
  kept().seen = s.at;
  const w = here();
  if (s.guide) return startGuide(s.guide, { auto: s.auto, at: s.task });
  openTab(s.composition ? { kind: 'composition', name: s.composition } : { kind: 'asset', name: s.asset! });
  if (s.t !== undefined) seek(s.t);
  if (!s.element) return;
  // the row the element is drawn in: its stretch on screen at t, else its first
  for (let i = 0; i < 40 && timeline.of(w)()?.composition !== (s.composition ?? null); i++) await new Promise((r) => setTimeout(r, 50));
  const tl = timeline.of(w)();
  const t = s.t ?? 0;
  const parts = tl?.tracks.flatMap((x) => x.parts).filter((p) => p.layer === s.element) ?? [];
  const part = parts.find((p) => t >= p.start && t < p.end) ?? parts[0];
  if (part) w.run(() => pickLayer(part.scene, s.element!));
}

/** Listens for as long as the window is on this server and project; reconnects when the stream drops. */
export function followProject() {
  effect(() => {
    const w = here();
    const url = `${base()}/api/events`;
    const stop = new AbortController();
    const listen = async () => {
      while (!stop.signal.aborted) {
        try {
          const r = await fetch(url, { signal: stop.signal });
          // what was deleted while the stream was not listening (live sync catching up as a cloud project opens on
          // the web, another device's or a cloud agent's change while it reconnected) closes its tabs and pins now
          w.run(() => void (kept().pruned = dropMissing()));
          const reader = r.body!.getReader();
          const text = new TextDecoder();
          let buf = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += text.decode(value, { stream: true });
            let k;
            while ((k = buf.indexOf('\n\n')) >= 0) {
              const block = buf.slice(0, k);
              buf = buf.slice(k + 2);
              const data = block
                .split('\n')
                .filter((l) => l.startsWith('data: '))
                .map((l) => l.slice(6))
                .join('\n');
              if (!data) continue;
              const e = JSON.parse(data) as { file?: string; show?: Show; download?: DownloadState; presence?: Participant[]; bake?: BakeProgress };
              if (e.presence) {
                w.run(() => presence.set(e.presence!));
                continue;
              }
              if (e.bake) {
                w.run(() => heardBake(e.bake!));
                continue;
              }
              w.run(() =>
                e.show ? void show(e.show) : e.file ? changed(e.file) : e.download ? (downloadHeard(e.download), mediaDownloadHeard(e.download)) : undefined,
              );
            }
          }
        } catch {
          /* the server went away or the window moved on: try again shortly */
        }
        if (!stop.signal.aborted) await new Promise((r) => setTimeout(r, 1000));
      }
    };
    void listen();
    // this window is on the project as long as it listens (presence.tsx)
    const leave = joinPresence();
    return () => {
      stop.abort();
      leave();
    };
  });
}
