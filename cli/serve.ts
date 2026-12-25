// `moga serve` as the one serve of this MOGA home (ops/shared-serve.ts): what it counts as being used, how it ends, and
// what a second `moga serve` does with the one that runs (docs/decisions/shared-serve.md#life).
import type { Server } from 'node:http';
import path from 'node:path';
import { workingFolders } from '../agent/working.ts';
import { MOGA_VERSION } from '../core/extension-manifest.ts';
import { logError } from '../core/log.ts';
import { SERVE_PROTOCOLS, type ServeInfo } from '../core/serve-info.ts';
import type { Door } from '../mcp/door.ts';
import { sessionsOpen } from '../mcp/http.ts';
import { startBroker } from '../ops/broker.ts';
import { downloadsRunning } from '../ops/download.ts';
import { isLive, liveSyncStatus } from '../ops/live-sync.ts';
import { REPO } from '../ops/project.ts';
import { openProject } from '../ops/projects.ts';
import { jobGate, jobsRunning } from '../ops/render-jobs.ts';
import { askServe, type Held } from '../ops/shared-serve.ts';
import { endPages } from '../server/pages.ts';
import { sharedServe } from '../server/shared-serve.ts';

/** Whether a project's room is still to get something this computer has: it is connected or trying to be, and a change
 * or a file is on its way. A room that refused it, one it only reads and one it stopped asking take nothing. */
function unsent(dir: string): boolean {
  if (!isLive(dir)) return false;
  const s = liveSyncStatus(dir);
  if (s.state === 'off' || s.state === 'error' || 'here' in s || s.read || s.paused) return false;
  const held = new Set(s.held);
  return !!(s.joining || s.uploading || s.unconfirmed?.length || s.pending?.some((f) => !held.has(f)));
}

/** This process as the home's serve: `handler` to answer with, `up` once it listens. */
export function shareServe(held: Held, door: Door, opened: () => string[], leaves: boolean) {
  let info: ServeInfo;
  const jobs = () => jobsRunning() + workingFolders().length + downloadsRunning();
  const broker = startBroker((e) => logError('broker', e));
  const shared = sharedServe({
    info: () => info,
    leaves,
    uses: {
      sessions: () => sessionsOpen() + door.sessions(),
      calls: door.calls,
      borrowers: broker.clients,
      jobs,
      unsent: () => opened().filter(unsent).length,
    },
    handingOver: () => {
      // a turn at work is finished whole, with the renders and exports it asks for
      jobGate.closed = () => !workingFolders().length;
      door.drain(jobs);
    },
  });
  return {
    handler: shared.handler,
    up(srv: Server, url: string) {
      info = { pid: process.pid, started: new Date().toISOString(), url, channel: door.channel, version: MOGA_VERSION, protocols: SERVE_PROTOCOLS, from: REPO };
      let ending = false;
      const end = () => {
        // asked again while it ends (a second Ctrl+C): at once
        if (ending) process.exit(0);
        ending = true;
        srv.close();
        srv.closeAllConnections();
        door.close();
        // its page servers are told to stop first, so CEF's processes end with it (#1550); the lock is given up last
        void Promise.all([endPages(), broker.stop()])
          .catch((e) => logError('serve.end', e))
          .finally(() => {
            held.release();
            process.exit(0);
          });
      };
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, end);
      shared.start(end);
      held.publish(info);
      // nobody can come to it any more, and what it has open lies in the home that is gone
      if (leaves) setInterval(() => held.found() || end(), 5000).unref();
    },
  };
}

/** A `moga serve` that found one running: its project is opened there, and the person told where. */
export async function useServe(there: ServeInfo, project: string | undefined): Promise<void> {
  const at = project ? `${there.url}/p/${openProject(path.resolve(project)).id}/` : `${there.url}/`;
  // served from the first time it is asked for, so what syncs or watches it starts now and not when a page opens
  if (project) await askServe('POST', `${at}api/ops/info`, {}, 60_000);
  console.log(`MOGA → ${at}  (MOGA ${there.version} runs here already, from ${there.from}, pid ${there.pid}; MOGA_HOME=<folder> gives a serve of its own)`);
}
