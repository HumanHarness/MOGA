// The Studio follows what agents do outside it. The server's event stream says when a project file changes (an agent
// editing through the CLI or MCP, or one in this window's conversation) and when an agent points the Studio at
// something with the show_in_studio operation; the Studio redraws, or goes there. It also tells how a download for the
// project is going (a package imported from the online library), which the card being imported shows.
import { PANEL_FILE } from '../../core/tool-panel.ts';
import { STATUS_FILE } from '../../core/sync-told.ts';
import { heardPanel, loadExtensionPanels } from './extension-panel';
import { loadToolPanel } from './tool-panel';
import type { PanelShown } from '../../core/panel-rpc.ts';
import { effect } from 'nsh';
import { base, rpc, stillInProject, working } from '../api';
import { here, perScope } from '../scope';
import { paramWrites, previewRevision } from '../timeline-read';
import { asset, chat, composition, follow, info, loadVersions, openTab, refresh, reviseProject, tabs, tell, timeline, versions } from '../store';
import { t as tr } from 'nsh/i18n';
import { usesStageComponent } from './preview-stage';
import { restoredPins } from './pins';
import { dropMissing } from './drop-gone';
import { pickLayer, seek } from './feedback';
import { startGuide } from './guide';
import { tourGuide } from './agent-tour';
import type { Tour } from '../../core/tour-rpc.ts';
import { loadPending } from './review';
import { openProperty } from './open-property';
import { openComparison } from './version-grid';
import type { ComparisonSource, OutsideTrouble } from '../../core/history.ts';
import { reloadTokens } from './choices';
import { tsxState } from './tsx-open';
import type { Download } from '../../core/library.ts';
import { downloadHeard } from './imports';
import { mediaDownloadHeard, mediaHeard } from './media-state';
import { cloudStatusNow } from './cloud-sync';
import { outsideHeard } from './outside-notice';
import { joinPresence, myPresenceId, presence, type Participant } from './presence';
import { followProxies, heardProxy, restoreProxies } from './proxy';
import { heardTranscription, restoreTranscriptions } from './transcribe';
import type { Job } from '../../core/render-rpc.ts';
import { givesUp, retryWait } from './live-retry.ts';
import { keepMessages } from './chat-keep';

type Show = {
  attr?: string;
  compare?: ComparisonSource[];
  composition?: string;
  asset?: string;
  t?: number;
  element?: string;
  guide?: string;
  task?: string;
  tour?: Tour;
  auto?: boolean;
  at: string;
};

const kept = perScope(() => ({
  wait: undefined as ReturnType<typeof setTimeout> | undefined,
  seen: '',
  pruned: Promise.resolve(),
  pruning: null as Promise<void> | null,
  again: false,
  redraws: new Set<string>(),
  /** The open TSX tab's last request when the first change it reads, still to refresh, was heard (tsx-phase.ts
   * `reread`); null: none of the changes is one it reads. */
  heard: null as number | null,
  redrawPreview: false,
  bump: undefined as ReturnType<typeof setTimeout> | undefined,
}));
/** Asks once whether open tabs are gone, for every composition or asset file heard of meanwhile: a project read or
 * an agent's batch of edits says so for many files at once, and each used to ask for the project's info, and through
 * it the missing media, the uses and the media states again (about 100 calls opening the sample). One check runs at
 * a time; files heard of while it runs get one more after it. */
function prune(): Promise<void> {
  const k = kept();
  if (k.pruning) {
    k.again = true;
    return k.pruning;
  }
  const w = here();
  k.pruning = (async () => {
    do {
      k.again = false;
      await w.run(dropMissing);
    } while (k.again);
  })().finally(() => (k.pruning = null));
  return k.pruning;
}
/** Whether the stage draws from this file. */
const shows = (f: string) =>
  (!!composition() && f === `compositions/${composition()}.json`) ||
  (!!asset() && f.startsWith('assets/')) ||
  f.startsWith('tokens') ||
  f.startsWith('components/') ||
  f.startsWith('pages/');
/** What is on the stage changed: draw it again, once for the files heard of together (a component is several files,
 * a project read is all of them; each bump of the revision asks for the uses, the media states and the missing media
 * again and reloads the stage). */
function redraw(f: string) {
  if (!shows(f)) return;
  const k = kept();
  const tag = /^components\/([^/]+)/.exec(f)?.[1];
  k.redrawPreview ||= !tag || usesStageComponent(tag);
  if (k.bump) return;
  const w = here();
  k.bump = setTimeout(() => {
    k.bump = undefined;
    const redraw = k.redrawPreview;
    k.redrawPreview = false;
    w.run(() => reviseProject(redraw));
  }, 50);
}
/** Whether a TSX tab's read can take this file: its composition, the compositions it imports (ops/tsx-definitions.ts)
 * and where the graph view draws its nodes (compositions/<name>.graph.json). Anything else (moga.json as a project
 * opens, a chat, media) leaves what read_tsx answers as it was, so it is not read again for it. */
const readByTsx = (f: string) => f.endsWith('.tsx') || f.endsWith('.graph.json');

function changed(file: string) {
  const w = here();
  const f = file.replace(/\\/g, '/');
  if (f === PANEL_FILE) return void loadToolPanel();
  // the link dropped, a change waits on the room: the rail says so now, not at its next ask (cloud-sync.tsx EVERY)
  if (f === STATUS_FILE) return cloudStatusNow();
  // a composition or an asset an agent deleted closes its tabs and pins first (drop-gone.ts), so the stage is never
  // asked to draw what is gone
  if (f.startsWith('compositions/') || f.startsWith('assets/')) {
    // drawn again once, after the check, however many of its files were heard of
    const k = kept();
    k.redraws.add(f);
    k.pruned = prune().then(() =>
      w.run(() => {
        const files = [...k.redraws];
        k.redraws.clear();
        files.forEach(redraw);
      }),
    );
  } else redraw(f);
  // a token made, set or deleted: the tokens panel, the presets and the tuned values read them again
  if (f === 'moga.json' || f.startsWith('assets/') || f.startsWith('media/luts/')) paramWrites.update((n) => n + 1);
  if (f.startsWith('tokens') || f === 'moga.json') reloadTokens();
  // the project's working colour space is in moga.json (docs/decisions/colour.md#project-colour), and the stage takes it
  // with its source: a change to it (here, from an agent or another device) is drawn again, over the frame on screen
  if (f === 'moga.json') previewRevision.update((n) => n + 1);
  // the first film made in a project with nothing open (an agent started from the start screen) comes up on its own
  const made = /^compositions\/([^/]+)\.(json|tsx)$/.exec(f);
  if (made && info()?.compositions.length === 0 && !tabs().length)
    openTab(made[2] === 'tsx' ? { kind: 'tsx', name: f } : { kind: 'composition', name: made[1]! });
  // the open conversation, a message or reply from another device in it
  const talk = /^chats\/([^/]+)\.json$/.exec(f);
  if (talk) return void chatChanged(talk[1]!);
  // a media file on its way (live sync): how far it has got, or in
  if (f.startsWith('media/') && !f.endsWith('.json')) {
    cloudStatusNow();
    return void mediaHeard(f).then((now) => now && w.run(() => void Promise.all([refresh({ tsx: false }), loadPending()])));
  }
  clearTimeout(kept().wait);
  // the open TSX tab's requests sent when the first change it reads was heard: a read it sends after has them
  if (readByTsx(f)) kept().heard ??= tsxState().asked;
  // and what agents changed waits for a look in the stack over the preview
  const pruned = kept().pruned;
  kept().wait = setTimeout(
    () =>
      void pruned.then(() =>
        w.run(() => {
          const after = kept().heard;
          kept().heard = null;
          return Promise.all([refresh(after === null ? { tsx: false } : { after }), loadPending()]);
        }),
      ),
    150,
  );
}
/** The open chat's file changed outside this window (another device's message or reply, live sync): read it again,
 * following a turn that is going there. A turn this window is following or sending already reads it. */
async function chatChanged(id: string) {
  const w = here();
  const open = chat();
  if (open?.id !== id || working(open)) return;
  const c = await rpc('get_chat', { id }, w);
  if (chat.of(w)()?.id !== id) return;
  w.run(() => {
    chat.set(keepMessages(chat(), c));
    if (working(c)) follow(id);
  });
}
async function show(s: Show) {
  // the stream may tell one show twice (the file is written once, watched twice)
  if (s.at === kept().seen) return;
  kept().seen = s.at;
  const w = here();
  if (s.tour) return startGuide(tourGuide(s.tour), { auto: s.auto });
  if (s.guide) return startGuide(s.guide, { auto: s.auto, at: s.task });
  // The request may reach the window before the files that tell it which compositions are in TSX.
  const names = s.compare?.map((x) => x.composition) ?? (s.composition ? [s.composition] : []);
  const missing = names.some((name) => !info()?.compositions.some((x) => x.name === name));
  const unseen = s.compare?.some(({ version, branch }) => branch === undefined && version !== 'now' && !versions().some((c) => c.id === version));
  if (missing || unseen) {
    const current = stillInProject(w);
    const [fresh] = await Promise.all([rpc('info', {}, w).catch(() => null), s.compare && loadVersions()]);
    if (!current()) return;
    return w.run(() => {
      if (kept().seen !== s.at) return;
      if (fresh) info.set(fresh);
      return showTarget(s);
    });
  }
  return showTarget(s);
}

async function showTarget(s: Show) {
  const w = here();
  if (s.compare) return openComparison(s.compare, s.t);
  const item = s.composition && info()?.compositions.find((c) => c.name === s.composition);
  if (item && 'format' in item && item.format === 'tsx' && s.element) return openProperty(item.name, s.element, s.attr, s.t);
  if (item && 'format' in item && item.format === 'tsx') openTab({ kind: 'tsx', name: `compositions/${item.name}.tsx` });
  else openTab(s.composition ? { kind: 'composition', name: s.composition } : { kind: 'asset', name: s.asset! });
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
  // Storage may deliver pins after the event stream has already reconnected.
  restoredPins().check = () => {
    kept().pruned = prune();
  };
  effect(() => {
    const w = here();
    const url = `${base()}/api/events`;
    const stop = new AbortController();
    // stopped after GIVE_UP_MS of failures; 重新连接 on the notice starts it again
    const restart = () => w.run(() => void listen());
    const listen = async () => {
      // a stream that will not open (the server is down, a tab its service worker does not answer for) is asked again
      // later and later, up to RETRY_MAX: never once a second for as long as the window stays open
      let failures = 0;
      let failingSince: number | null = null;
      while (!stop.signal.aborted) {
        let opened = false;
        try {
          const r = await fetch(url, { signal: stop.signal });
          if (!r.ok || !r.body) throw new Error(`events: ${r.status}`);
          opened = true;
          w.run(restoreProxies);
          w.run(restoreTranscriptions);
          w.run(() => void loadExtensionPanels());
          // what was deleted while the stream was not listening (live sync catching up as a cloud project opens on
          // the web, another device's or a cloud agent's change while it reconnected) closes its tabs and pins now
          w.run(() => void (kept().pruned = dropMissing()));
          const reader = r.body!.getReader();
          const text = new TextDecoder();
          let buf = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done || stop.signal.aborted) break;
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
              const e = JSON.parse(data) as {
                file?: string;
                show?: Show;
                download?: Download;
                presence?: Participant[];
                job?: Job;
                panel?: PanelShown;
                extensions?: true;
                outside?: OutsideTrouble;
              };
              if (e.job) {
                if (e.job.saved === false) w.run(cloudStatusNow);
                w.run(() => heardProxy(e.job!));
                w.run(() => heardTranscription(e.job!));
                continue;
              }
              if (e.panel) {
                w.run(() => heardPanel(e.panel!));
                continue;
              }
              if (e.extensions) {
                w.run(() => void loadExtensionPanels());
                continue;
              }
              if (e.outside) {
                w.run(() => outsideHeard(e.outside!));
                continue;
              }
              if (e.presence) {
                w.run(() => presence.set(e.presence!));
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
        failures = opened ? 0 : failures + 1;
        failingSince = opened ? null : (failingSince ?? Date.now());
        if (givesUp(failingSince, Date.now())) {
          if (!stop.signal.aborted) w.run(() => tell(tr('sync.events_stopped'), { label: tr('sync.reconnect'), run: restart }, true));
          return;
        }
        if (!stop.signal.aborted) await new Promise((r) => setTimeout(r, retryWait(failures)));
      }
    };
    void listen();
    // this window is on the project as long as it listens (presence.tsx)
    const leave = joinPresence();
    const stopDemand = followProxies(myPresenceId());
    return () => {
      stop.abort();
      stopDemand();
      leave();
    };
  });
}
