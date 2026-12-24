import { signal } from 'nsh';
import type { Job } from '../../core/render-rpc.ts';
import type { ProxyResults } from '../../core/proxy-rpc.ts';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { base, inApp, rpc, stillInProject, WEB } from '../api';
import { here, scopes, scopedComputed } from '../scope';
import { post } from './preview-stage';
import { refreshDemand, watchDemand } from './proxy-demand';

type Settings = ProxyResults['proxy_settings'];
export type ProxyJob = Job & {
  /** A proxy never fetches a model or transcribes: those stages are a transcription's, which shares the queue. */
  stage?: Exclude<Job['stage'], 'fetching' | 'transcribing'>;
  input: Pick<Settings, 'size' | 'format'> & { src: string };
  result?: { width?: number; height?: number; original?: boolean };
};

const isProxy = (j: Job): j is ProxyJob => j.kind === 'proxy' && typeof (j.input as { src?: unknown } | null)?.src === 'string';
const supported = () => !WEB && !inApp();
/** The server keeps this project's choices on the device. The stream belongs to one project window. */
const project = scopedComputed(() => ({
  base: base(),
  settings: signal<Settings | null>(null),
  changed: 0,
  jobs: signal<ProxyJob[]>([]),
  error: signal(''),
  selected: signal(''),
  snapshot: 0,
}));
export const proxySettings = () => project().settings();
export const proxyJobs = () => project().jobs();
export const proxyError = () => project().error();
export const proxyPick = () => project().selected();
export const pickProxy = (src: string) => project().selected.set(src);

export const proxyCounts = scopedComputed(() => {
  const all = proxyJobs();
  const running = all.filter((j) => j.status === 'running').length;
  const done = all.filter((j) => j.status === 'done').length;
  const failed = all.filter((j) => j.status === 'failed').length;
  return { running, done, failed, total: running + done + failed };
});

/** A retry has a new id. Keep the most recent attempt for each source and format, ignoring late answers to a
 * create or cancel that the stream already reported. Only this batch's successes count in the header. */
function merge(jobs: ProxyJob[], job: ProxyJob) {
  const prev = jobs.find((j) => j.id === job.id);
  if (prev) {
    if (prev.status !== 'running' || (job.status === 'running' && job.stage === prev.stage && job.done < prev.done)) return jobs;
    return jobs.map((j) => (j === prev ? job : j));
  }
  const next = jobs.filter(
    (j) => j.status === 'running' || j.input.src !== job.input.src || j.input.format !== job.input.format || j.input.size !== job.input.size,
  );
  return [...next, job];
}

/** The stage's clips of this file, opened before its proxy was made, can move to it. */
const proxyReady = (job: ProxyJob) => post({ type: 'proxy-ready', src: job.input.src });

export function heardProxy(job: Job) {
  if (!isProxy(job)) return;
  const p = project();
  const jobs = p.jobs();
  const fresh = job.status === 'running' && !jobs.some((j) => j.status === 'running');
  if (job.status === 'done' && jobs.find((j) => j.id === job.id)?.status !== 'done') proxyReady(job);
  p.jobs.set(merge(fresh ? jobs.filter((j) => j.status !== 'done') : jobs, job));
}

/** Restore snapshots on every connection. A job updated while the read was in flight wins over the snapshot. */
export function restoreProxies() {
  if (!supported()) return;
  const w = here();
  const p = project();
  const current = stillInProject(w);
  const request = ++p.snapshot;
  const prefs = p.changed;
  void rpc('proxy_settings', {}, w)
    .then((settings) => {
      if (settings?.formats && current() && prefs === p.changed && request === p.snapshot) {
        p.settings.set(settings);
        w.run(refreshDemand);
      }
    })
    .catch(() => {});
  const before = new Set(p.jobs());
  void rpc('jobs', {}, w)
    .then((all) => {
      if (!current() || request !== p.snapshot || !Array.isArray(all)) return;
      const heard = p.jobs().filter((j) => !before.has(j));
      const jobs = all.filter(isProxy).sort((a, b) => a.started.localeCompare(b.started));
      // finished while the connection was down
      for (const j of jobs) if (j.status === 'done' && p.jobs().some((o) => o.id === j.id && o.status === 'running')) proxyReady(j);
      const snapshot = jobs.filter((j) => !heard.some((n) => n.id === j.id)).reduce<ProxyJob[]>(merge, []);
      p.jobs.set(heard.reduce(merge, snapshot));
    })
    .catch(() => {});
}

export function followProxies(window: string) {
  if (!supported()) return () => {};
  return watchDemand(
    window,
    () => !!proxyCounts().running,
    (size) => {
      const v = proxySettings();
      if (v?.size === 'auto' && size && size !== v.effectiveSize) project().settings.set({ ...v, effectiveSize: size });
    },
  );
}

/** Serialize rapid choices to keep the last selection on disk and on screen. Only a deliberate change asks
 * every open clip to switch sources. A finished job asks it of its own file's (`proxy-ready`), and the desktop's stage
 * moves them as it rests (#2402). */
let saving = Promise.resolve();
export function chooseProxy(input: RpcInput<'proxy_settings'>) {
  const w = here();
  const p = project();
  const current = stillInProject(w);
  p.changed++;
  saving = saving
    .then(async () => {
      if (!current()) return;
      const saved = await rpc('proxy_settings', input, w);
      p.error.set('');
      for (const scope of scopes())
        if (!scope.closed && base.of(scope)() === p.base)
          scope.run(() => {
            project().changed++;
            project().settings.set(saved);
            refreshDemand();
            post({ type: 'proxy-settings' });
          });
    })
    .catch((e: Error) => p.error.set(e.message));
}

export function runProxy(src: string, cancel?: string) {
  const w = here();
  const current = stillInProject(w);
  const p = project();
  p.error.set('');
  const before = p.jobs();
  const op = cancel ? rpc('cancel', { job: cancel }, w) : rpc('create_proxy', { src }, w);
  void op
    .then((job) => {
      if (!current() || !isProxy(job)) return;
      const event = p.jobs().find((j) => j.id === job.id);
      if (!event || before.includes(event)) w.run(() => heardProxy(job));
    })
    .catch((e: Error) => p.error.set(e.message));
}
