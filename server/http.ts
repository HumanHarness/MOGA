// The full HTTP surface (DP6): the stage server, the operation API and the Studio app.
//   GET  /api/stage, /runtime, /core, fonts       → ops/stage-server.ts
//   GET  /api/engine-source?composition=x       → ops/engine-preview.ts (the preview through the engine; &tune=<JSON>, or
//                                                 &version=<id> for one still in JSON at an older version)
//   GET  /api/engine-source?package=<name>&item=<kind:name> → a Hub item as the engine's source (ops/market-preview.ts)
//   GET  /api/engine-source?tsx=compositions/x.tsx → the same for a TSX composition, as written (&tune=<JSON> or &version=<id> with optional &branch=<name>)
//   GET  /api/engine-source?reference=<path>      → a reference video as a composition that draws it (ops/engine-preview.ts)
//   POST /api/pages  { pages, budget }            → server/pages.ts (the <Html> pages an engine preview wants, drawn by CEF)
//   GET  /api/baked-stamp                         → { stamp }: the project's files as a baked frame's key takes them
//   POST /api/baked-stamp { files }               → { stamp }: the same, of media only the files named
//   PUT  /baked/engine/<key>.rgba.z  body = MOG2  → kept in out/baked/engine/ (ops/engine-baked.ts); GET reads it back
//   PUT  /baked/pages/<name>.rgba.z   body = MOG2  → an <Html> page's frame, kept in out/baked/pages/; GET reads it back
//   GET  /api/pages-kept?names=<name>,…           → { kept: [name] }: which page frames are kept (runtime/engine-page-bake.ts)
//   GET  /api/page-folder?src=<page>              → { hash }: the page's folder as its frames' names take it (ops/page-frames.ts)
//   GET  /api/events                              → server-sent events: project files changed, render job and download progress
//   GET  /api/ops                                 → every operation with its JSON schema
//   POST /api/ops/<name>   body = input JSON      → { ok, result } | { ok: false, error }
//                                                  (chat_send with stream: an AI SDK UI message stream instead)
//   GET  /files/*                                 → the project's out/ folder
//   GET  /library/examples/<id>.png | .mp4 | -strip.png → the frame, clip and strip an example was judged on; <id>.webp, <id>-end.webp a note's kept frames
//   GET  /*                                       → studio-web/ (the Studio, packaged for the browser: pnpm studio:web)
import type { PanelShown } from '../core/panel-rpc.ts';
import fs from 'node:fs';
import stream from 'node:stream';
import path from 'node:path';
import type { RequestListener, ServerResponse } from 'node:http';
import { Project, REPO } from '../ops/project.ts';
import type { Context } from '../ops/context.ts';
import { UIStream, type registry as Registry } from '../ops/registry.ts';
import { pipeUIMessageStreamToResponse } from 'ai';
import { serveStage, sendFile, json, listen } from '../ops/stage-server.ts';
import { colourTable, placeholdersLater } from '../ops/media-ids.ts';
import { readOwn } from '../ops/tokens.ts';
import { flattenTokens } from '../core/core.ts';
import { projectColourBundle, projectWorking } from '../ops/project-working.ts';
import { enginePreview, nativeFolders, packSheets, pickable, referencePreview, tsxPreview } from '../ops/engine-preview.ts';
import { branchSource } from '../ops/registry/branch-store.ts';
import { versionProject, versionSource } from '../ops/engine-history.ts';
import { marketSource } from '../ops/market-source.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { logError } from '../core/log.ts';
import { downloadEvents, type Download } from '../ops/download.ts';
import { isPresenceFile, participants, presenceEvents, readFiles, type Participant } from '../ops/presence.ts';
import { stamp } from '../ops/memo.ts';
import { isTsxPath } from '../core/tsx-tree.ts';
import { watchPresenceRequests } from '../ops/presence-view.ts';
import { presenceHost } from '../ops/presence-agent.ts';
import { onClosed, projectById } from '../ops/projects.ts';
import { heard, remoteWrites } from '../ops/live-sync.ts';
import { atomicWrites } from '../ops/write-atomic.ts';
import { closePages, frame, pagesFor, pagesWaiting } from './pages.ts';
import { bakedFramePath, bakedStamp, keptFrames, putBakedFrame, usedBakedFrame, type BakedKind } from '../ops/engine-baked.ts';
import { pageFolderHash } from '../ops/page-frames.ts';
import { followExtensions } from '../ops/extensions.ts';
import { closePanels, onPanelChanged, panelsHear } from '../ops/panel/host.ts';
import { Unconfirmed } from '../core/unconfirmed.ts';
import { errorCode } from '../core/error-code.ts';
import { halfCopy } from '../ops/rel.ts';

export { listen };

// A Mac can stop delivering recursive notifications entirely, even for a second process editing
// a composition. Stat only the open project's flat composition directory and its documents. Node
// shares each stat watcher across subscribers. Do not walk footage, media, output or history.
function followCompositions(dir: string, changed: (file: string) => void) {
  const folder = path.join(dir, 'compositions');
  const known = new Map<string, { version: string; check: () => void }>();
  const options = { interval: 2000, persistent: false };
  const scan = (initial = false) => {
    let names: string[];
    try {
      names = fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.(json|tsx)$/.test(e.name))
        .map((e) => e.name);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return;
      names = [];
    }
    const remaining = new Set(known.keys());
    for (const name of names) {
      const file = path.join('compositions', name);
      remaining.delete(file);
      if (known.has(file)) continue;
      const abs = path.join(dir, file);
      const check = () => {
        const prior = known.get(file);
        if (!prior) return;
        try {
          const version = stamp(abs);
          if (prior.version === version) return;
          prior.version = version;
          changed(file);
        } catch {
          /* transient failure, leave the last successful stamp */
        }
      };
      try {
        const version = stamp(abs);
        fs.watchFile(abs, options, check);
        known.set(file, { version, check });
        if (!initial) changed(file);
      } catch {
        /* the file may have disappeared during the scan */
      }
    }
    for (const file of remaining) {
      const prior = known.get(file)!;
      fs.unwatchFile(path.join(dir, file), prior.check);
      known.delete(file);
      if (prior.version !== '-') changed(file);
    }
  };
  const rescan = () => scan();
  fs.watchFile(folder, options, rescan);
  scan(true);
  return {
    notify(file: string) {
      const prior = known.get(file);
      if (prior) prior.check();
      else changed(file);
    },
    stop() {
      fs.unwatchFile(folder, rescan);
      for (const [file, { check }] of known) fs.unwatchFile(path.join(dir, file), check);
      known.clear();
    },
  };
}

/** The live update streams open on each project folder, each ended with its folder watch closed. */
const streams = new Map<string, Set<() => void>>();
/** Ends every live update stream on a project's folder: its watches close (a Studio still on it asks again). */
export function endStreams(dir: string) {
  for (const end of streams.get(path.resolve(dir)) ?? []) end();
}

/** The other projects a server serves at /p/<id>/, each with its own handler and context (renderer, conversations),
 * made the first time it is asked for. A project closed (deleted, or taken off the list with close) is served no more:
 * its live updates end and its renderer closes. */
export function servedProjects(make: (dir: string, id: string) => { handler: RequestListener; ctx: Context }) {
  const open = new Map<string, { handler: RequestListener; ctx: Context }>();
  onClosed.add((id, dir) => {
    endStreams(dir);
    closePages(dir);
    const o = open.get(id);
    open.delete(id);
    void o?.ctx.renderer.close().catch(() => {});
  });
  return {
    of(id: string): RequestListener {
      if (!open.has(id)) open.set(id, make(projectById(id).dir, id));
      return open.get(id)!.handler;
    },
    ids: () => [...open.keys()],
  };
}

/**
 * Answers a request that failed: { ok: false, error, ref } with the status, and the error's code and values when it
 * has them (core/error-code.ts); or, when its answer had already begun (a stream, a file), ends it there, since a
 * second head would throw and take the whole server down.
 */
export function failed(res: ServerResponse, code: number, e: unknown, ref: string) {
  if (res.headersSent) return void res.destroy();
  json(res, code, {
    ok: false,
    error: (e as Error).message,
    ref,
    ...errorCode(e),
  });
}

/** A client can replace the frame as soon as it has Content-Length bytes. On Windows
 * the read handle must already be closed by then, even for a one-block response. */
async function sendBaked(res: ServerResponse, file: string | null, head: boolean) {
  const handle =
    file &&
    (await fs.promises.open(file, 'r').catch((error) => {
      if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error;
      return null;
    }));
  if (!handle) return void res.writeHead(404, { 'cache-control': 'no-store' }).end();
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= handle.close());
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return void res.writeHead(404, { 'cache-control': 'no-store' }).end();
    const size = stat.size;
    if (head || !size) await close();
    usedBakedFrame(file);
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'cache-control': 'no-store',
      'accept-ranges': 'bytes',
      'content-length': size,
    });
    if (head || !size) return void res.end();
    await stream.promises.pipeline(async function* ({ signal } = {}) {
      let left = size;
      while (left > 0) {
        signal?.throwIfAborted();
        const block = Buffer.allocUnsafe(Math.min(left, 64 * 1024));
        const { bytesRead } = await handle.read(block);
        if (!bytesRead) throw new Error('Short baked frame');
        left -= bytesRead;
        if (!left) await close();
        yield block.subarray(0, bytesRead);
      }
    }, res);
  } finally {
    await close();
  }
}

/**
 * Several projects from one server: /p/<id>/… is that project's own handler (its operations, stage, files), made the
 * first time it is asked for; everything else is the project the server was started with.
 */
export function withProjects(main: RequestListener, of: (id: string) => RequestListener): RequestListener {
  return (req, res) => {
    const m = /^\/p\/(p[0-9a-f]{10})(\/.*)?$/.exec((req.url || '/').split('?')[0]);
    if (!m) return main(req, res);
    let h: RequestListener;
    try {
      h = of(m[1]);
    } catch (e) {
      return json(res, 404, { ok: false, error: (e as Error).message });
    }
    req.url = (m[2] || '/') + (req.url!.includes('?') ? req.url!.slice(req.url!.indexOf('?')) : '');
    return h(req, res);
  };
}

// The Studio's page, marked as served by this MOGA so the Studio calls the address it was opened at (studio/api.ts).
// A checkout that has not built it says how to.
function sendStudio(res: ServerResponse, dir: string) {
  const f = path.join(dir, 'index.html');
  if (!fs.existsSync(f))
    return res
      .writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      .end('The browser Studio is not built in this checkout: run `pnpm studio:web` (needs NSH), or open the desktop Studio (`pnpm studio`).');
  const html = fs.readFileSync(f, 'utf8').replace('<head>', '<head>\n<script>globalThis.mogaServed = true</script>');
  res
    .writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    })
    .end(html);
}

export function createHandler(
  project: Project,
  {
    registry,
    ctx,
    mcp,
    inTab = false,
  }: {
    registry?: typeof Registry;
    ctx?: Context;
    mcp?: RequestListener;
    inTab?: boolean;
  } = {},
): RequestListener {
  // this process serves the Studio: it holds who is on the project; agents in other processes write to it
  presenceHost();
  // and its event stream says when a library's placeholders are in, so no listing waits for them (a browser tab's
  // stream is web/src/serve.ts's: there a listing still waits)
  if (!inTab) placeholdersLater.tell = (dir) => heard.forEach((f) => f(path.resolve(dir), 'out/placeholders.json'));
  const appDir = path.join(REPO, 'studio-web');
  return async (req, res) => {
    const u = new URL(req.url || '/', 'http://x');
    if (mcp && u.pathname === '/mcp') {
      // Local harnesses use a loopback URL. Browser origins never need this transport.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '') || req.headers.origin) return json(res, 403, { error: 'Local MCP clients only' });
      try {
        await mcp(req, res);
      } catch (e) {
        failed(res, 500, e, logError('server.mcp', e));
      }
      return;
    }
    // On loopback, `listen` decides who is answered and with which CORS headers (ops/local-guard.ts): other sites reach
    // only the stage's files. In a tab, the requests are the tab's own (web/src/serve.ts).
    if (inTab) {
      res.setHeader('access-control-allow-origin', '*');
      if (req.method === 'OPTIONS') {
        res
          .writeHead(204, {
            'access-control-allow-methods': 'GET, POST, PUT',
            'access-control-allow-headers': 'content-type',
          })
          .end();
        return;
      }
    }
    try {
      // a frame the engine preview baked, or a page's frame kept (ops/engine-baked.ts), before the stage's files
      // answer its GET
      const kept = /^\/baked\/(engine|pages)\/([^/]+)$/.exec(u.pathname);
      if (kept) {
        const kind = kept[1] as BakedKind;
        const name = decodeURIComponent(kept[2]!);
        if (req.method === 'PUT') {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const saved = putBakedFrame(project.dir, name, Buffer.concat(chunks), inTab, kind);
          return void res.writeHead(saved ? 204 : 507, { 'cache-control': 'no-store' }).end();
        }
        const f = bakedFramePath(project.dir, name, kind);
        return await sendBaked(res, f, req.method === 'HEAD');
      }
      if (serveStage(project, req, res, u)) return;
      // the composition as the engine's source, for the preview through the engine (runtime/engine-stage.html)
      if (u.pathname === '/api/engine-source') {
        // a reference video, drawn by the engine as a composition of its own (the native preview)
        const ref = u.searchParams.get('reference');
        if (ref !== null) {
          try {
            return json(res, 200, {
              ...referencePreview(project.dir, ref, project.config.references ?? []),
              sheets: packSheets(project.dir),
              ...nativeFolders(project.dir),
              colours: colourTable(project.dir),
              working: projectWorking(project.dir),
              colourConfig: await projectColourBundle(project.dir),
            });
          } catch (e) {
            return json(res, 404, { error: (e as Error).message });
          }
        }
        // a Hub item, played before it is imported (studio/features/market-stage.tsx): from its own throwaway project
        const pkg = u.searchParams.get('package');
        if (pkg !== null) {
          try {
            const { source, dir, fonts, deviceHtml, publicHash } = await marketSource(
              pkg,
              u.searchParams.get('item') ?? '',
              u.searchParams.get('theme') || undefined,
            );
            if (inTab && publicHash) res.setHeader('x-moga-preview-hash', publicHash);
            return json(res, 200, {
              ...source,
              ...(inTab && deviceHtml ? { deviceHtml } : {}),
              ...(inTab && fonts ? { fonts } : {}),
              sheets: packSheets(dir),
              ...nativeFolders(dir),
              colours: colourTable(dir),
              working: projectWorking(dir),
              colourConfig: await projectColourBundle(dir),
            });
          } catch (e) {
            return json(res, 404, { error: (e as Error).message });
          }
        }
        const tsx = u.searchParams.get('tsx');
        const branch = u.searchParams.get('branch');
        const version = u.searchParams.get('version');
        if (branch !== null && (!tsx || !version))
          return json(res, 404, {
            error: 'A branch requires a TSX composition and a pinned version',
          });
        if (tsx) {
          try {
            const read = version === null ? undefined : branch === null ? versionSource(project, version) : branchSource(project, branch, version, tsx);
            return json(res, 200, {
              ...tsxPreview(
                project.dir,
                tsx,
                parseTsx,
                read ? null : JSON.parse(u.searchParams.get('tune') || 'null'),
                read,
                read ? {} : flattenTokens(readOwn(project)),
                u.searchParams.get('theme') ?? 'light',
              ),
              ...(read ? { version } : {}),
              ...(branch !== null ? { branch } : {}),
              sheets: packSheets(project.dir),
              ...nativeFolders(project.dir),
              colours: colourTable(project.dir),
              working: projectWorking(project.dir),
              colourConfig: await projectColourBundle(project.dir),
            });
          } catch (e) {
            return json(res, 404, { error: (e as Error).message });
          }
        }
        const composition = u.searchParams.get('composition') || '';
        const theme = u.searchParams.get('theme') || undefined;
        let compiled, tune;
        // a composition still in JSON at an older version (the compare, studio/features/compare.tsx): converted from
        // that version's files, written out as a project of their own
        let dir = project.dir;
        try {
          if (version !== null) dir = versionProject(project, version);
          compiled = dir === project.dir ? project.compiled({ composition }) : new Project(dir).compiled({ composition });
          // values the Studio tuned and has not written (&tune=<JSON>), converted in place of the elements' own
          tune = JSON.parse(u.searchParams.get('tune') || 'null');
        } catch (e) {
          return json(res, 404, { error: (e as Error).message });
        }
        return json(res, 200, {
          ...enginePreview(dir, composition, compiled, theme, tune, dir === project.dir ? undefined : project.dir),
          ...(version !== null ? { version } : {}),
          sheets: packSheets(project.dir),
          ...nativeFolders(project.dir),
          colours: colourTable(project.dir),
          working: projectWorking(project.dir),
          pickable: pickable(compiled),
        });
      }
      if (u.pathname === '/api/baked-stamp' && req.method === 'POST') {
        // the files a composition names: a file it does not name, added or changed, leaves its frames kept
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const asked = JSON.parse(Buffer.concat(chunks).toString() || '{}') as {
          files?: unknown;
        };
        const files = Array.isArray(asked.files) ? asked.files.filter((f): f is string => typeof f === 'string') : undefined;
        return json(res, 200, { stamp: bakedStamp(project.dir, files) });
      }
      if (u.pathname === '/api/baked-stamp') return json(res, 200, { stamp: bakedStamp(project.dir) });
      if (u.pathname === '/api/pages-kept')
        return json(res, 200, {
          kept: keptFrames(project.dir, (u.searchParams.get('names') ?? '').split(',').filter(Boolean), 'pages'),
        });
      if (u.pathname === '/api/page-folder')
        return json(res, 200, {
          hash: await pageFolderHash(project.dir, u.searchParams.get('src') ?? ''),
        });
      if (u.pathname === '/api/pages' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const pages = pagesFor(project.dir);
        const waiting = pages && pagesWaiting();
        const answer = waiting
          ? waiting
          : pages
            ? await pages.ask(JSON.parse(Buffer.concat(chunks).toString() || '{}')).catch((e: Error) => frame({ error: e.message }))
            : frame({
                error: 'no moga-gpu built with --features cef: <Html> pages are drawn as nothing',
              });
        res
          .writeHead(200, {
            'content-type': 'application/octet-stream',
            'cache-control': 'no-store',
          })
          .end(answer);
        return;
      }
      if (u.pathname === '/api/events') {
        // live updates: an agent edits through the CLI or MCP, the Studio redraws
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        });
        res.write('retry: 1000\n\n');
        // a project deleted while the server still serves it (the one it started with) has nothing to watch: the
        // stream stays open and quiet, so a Studio on it does not ask again every second
        if (!fs.existsSync(project.dir)) return;
        let timer: NodeJS.Timeout | undefined;
        // every file changed in a burst is told, not only the last: a revision live sync brought from another device
        // removes a composition and writes other files at once, and the Studio closes the tabs of what is gone only
        // when it hears of that composition's file (studio/features/live.ts)
        const pending = new Set<string>();
        const changed = (f: string) => {
          pending.add(f);
          clearTimeout(timer);
          timer = setTimeout(() => {
            for (const file of pending) res.write(`data: ${JSON.stringify({ file })}\n\n`);
            panelsHear(project.dir, pending);
            pending.clear();
          }, 60);
        };
        // a clip or picture replaced under the same name from outside MOGA is told too: the Studio draws again what
        // uses it (media-state.ts mediaHeard), with the stamp of the files it names, so frames kept of the old one
        // go. A copy still being made (halfCopy, `.partial`) or a hidden file is not.
        const mediaFile = (f: string) =>
          f.startsWith('media/') && !f.endsWith('.partial') && f.split('/').every((part) => !part.startsWith('.') && !halfCopy(part));
        const relevant = (f: string) => f.endsWith('.json') || (f.startsWith('compositions/') && isTsxPath(f)) || mediaFile(f);
        const w = fs.watch(project.dir, { recursive: true }, (_, f) => saw(f));
        // a file this process wrote beside and renamed over (ops/write-atomic.ts: an operation's JSON and TSX writes) is
        // told here as well, whatever the system's watcher reports for a rename
        const root = path.resolve(project.dir) + path.sep;
        const onAtomic = (file: string) => {
          const abs = path.resolve(file);
          if (abs.startsWith(root)) saw(abs.slice(root.length));
        };
        atomicWrites.add(onAtomic);
        function saw(f: string | null) {
          if (f === path.join('out', 'show.json')) {
            // an agent pointing the Studio at something (the show_in_studio operation)
            try {
              res.write(`data: ${JSON.stringify({ show: JSON.parse(fs.readFileSync(path.join(project.dir, f), 'utf8')) })}\n\n`);
            } catch {
              /* half written: the next change event has it */
            }
            return;
          }
          // an agent in another process said where it is (ops/presence.ts)
          if (f && isPresenceFile(f)) return readFiles(project.dir);
          // a project component's code is drawn too (components/<tag>/component.js)
          if (!f || f.startsWith('out') || !(relevant(f.replace(/\\/g, '/')) || /^components[\\/]/.test(f))) return;
          if (fallback) fallback.notify(f);
          else changed(f);
        }
        const fallback = process.platform === 'darwin' ? followCompositions(project.dir, changed) : null;
        // On Linux the recursive watch lists each new folder itself, and one that is gone by then (another process's
        // footage stills, made in a .part folder and removed) is an error event: without a listener it ends the server
        w.on('error', () => {});
        // render jobs report progress on the same stream
        const onJob = (job: unknown) => res.write(`data: ${JSON.stringify({ job })}\n\n`);
        ctx?.renderer.on('job', onJob);
        // and downloads for this project (hub_import, import_package url) theirs
        const mine = path.resolve(project.dir);
        // The room knows every file it wrote, even if the system drops the entire watch batch.
        // Queue documents alongside native events so a burst still delivers each path once.
        const onRemote = (dir: string, files: string[]) => {
          if (path.resolve(dir) === mine) for (const file of files) if (relevant(file)) changed(path.normalize(file));
        };
        remoteWrites.add(onRemote);
        const onDownload = (download: Download) => {
          if (download.project === mine) res.write(`data: ${JSON.stringify({ download })}\n\n`);
        };
        downloadEvents.on('download', onDownload);
        // and who is on the project (ops/presence.ts): the whole list, whenever it changes, and once now
        const onPresence = (dir: string, presence: Participant[]) => {
          if (dir === mine) res.write(`data: ${JSON.stringify({ presence })}\n\n`);
        };
        presenceEvents.on('presence', onPresence);
        readFiles(mine);
        res.write(`data: ${JSON.stringify({ presence: participants(mine) })}\n\n`);
        // and live sync's: a chat whose reply another device is making, a media file on its way (no write seen here)
        const onHeard = (dir: string, file: string) => {
          if (dir === mine) res.write(`data: ${JSON.stringify({ file })}\n\n`);
        };
        heard.add(onHeard);
        // and an extension's panel that changed by itself: its code saved, its access ended (ops/panel/host.ts)
        const onPanel = (dir: string, panel: PanelShown) => {
          if (path.resolve(dir) === mine) res.write(`data: ${JSON.stringify({ panel })}\n\n`);
        };
        onPanelChanged.add(onPanel);
        const unfollow = followExtensions(() => res.write(`data: ${JSON.stringify({ extensions: true })}\n\n`));
        const ends = streams.get(mine) ?? streams.set(mine, new Set()).get(mine)!;
        if (!ends.size) watchPresenceRequests(mine, true);
        const end = () => {
          if (ends.delete(end) && !ends.size) watchPresenceRequests(mine, false);
          remoteWrites.delete(onRemote);
          clearTimeout(timer);
          fallback?.stop();
          w.close();
          atomicWrites.delete(onAtomic);
          ctx?.renderer.off('job', onJob);
          downloadEvents.off('download', onDownload);
          presenceEvents.off('presence', onPresence);
          heard.delete(onHeard);
          onPanelChanged.delete(onPanel);
          unfollow();
          // no Studio came back to the project: the panels it had open stop
          if (!ends.size) setTimeout(() => ends.size || closePanels(project.dir), 15_000).unref();
          res.end();
        };
        ends.add(end);
        req.on('close', end);
        return;
      }
      if (registry && u.pathname === '/api/ops' && req.method === 'GET') return json(res, 200, registry.describe());
      if (registry && u.pathname.startsWith('/api/ops/') && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const name = u.pathname.slice('/api/ops/'.length);
        try {
          // a caller that goes away (the Studio's background work giving way to playing) stops the operation's slow step
          const gone = new AbortController();
          res.on('close', () => res.writableFinished || gone.abort());
          const result = await registry.run(name, body ? JSON.parse(body) : {}, { ...ctx!, surface: 'http', signal: gone.signal });
          // chat_send with stream: the reply as it is made, in the AI SDK's UI message stream protocol
          if (result instanceof UIStream)
            return pipeUIMessageStreamToResponse({
              response: res,
              stream: result.stream,
            });
          return json(res, 200, { ok: true, result });
        } catch (e) {
          if (e instanceof Unconfirmed) return json(res, 200, { ok: false, applied: true, result: e.result, error: e.message, ref: logError(`op.${name}`, e) });
          // the reference the person sees beside the message, which finds the error in the log (logs <ref>)
          return failed(res, 400, e, logError(`op.${name}`, e));
        }
      }
      // the frames judged examples were made on
      if (u.pathname.startsWith('/library/')) {
        const lib = path.join(project.dir, 'library');
        const f = path.join(lib, path.normalize(decodeURIComponent(u.pathname.slice('/library/'.length))));
        if (f.startsWith(lib + path.sep) && /\.(png|webp|mp4)$/.test(f) && sendFile(res, f, req.headers.range)) return;
      }
      if (u.pathname.startsWith('/files/') && ctx && ctx.outDir) {
        // names with spaces or Chinese come percent-encoded
        const f = path.join(ctx.outDir, path.normalize(decodeURIComponent(u.pathname.slice(7))));
        if (f.startsWith(ctx.outDir) && sendFile(res, f)) return;
      }
      const f = path.join(appDir, path.normalize(u.pathname));
      if (u.pathname !== '/' && f.startsWith(appDir + path.sep) && sendFile(res, f, undefined, false, true)) return;
      if (u.pathname === '/' || u.pathname === '/index.html') return sendStudio(res, appDir);
      res.writeHead(404).end('not found');
    } catch (e) {
      failed(res, 500, e, logError('http.error', e, { data: { path: u.pathname } }));
    }
  };
}
